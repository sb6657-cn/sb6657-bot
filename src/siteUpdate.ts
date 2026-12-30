import { Channel, Context, h, Time, Universal } from 'koishi';
import { getSiteUpdate } from './api';
import type { SiteUpdateConfig } from './types/config';

export function useSiteUpdate(ctx: Context, config: SiteUpdateConfig) {
    const guilds = [...new Set(config.guilds.map((id) => id.trim()).filter((id) => /^[1-9]\d*$/.test(id)))];
    if (!config.enabled || !guilds.length) return;

    ctx.inject(['database', 'http'], (ctx) => {
        ctx.model.extend('sb6657_site_update', { id: 'unsigned', version: 'string' });
        let disposed = false;
        let running = false;
        let lastWarning = '';
        ctx.on('dispose', () => {
            disposed = true;
        });

        async function broadcast(message: string) {
            const channels = await ctx.database.get('channel', { platform: ['onebot', 'qq'], id: guilds });
            const onebots = ctx.bots.filter((bot) => bot.platform === 'onebot');
            const fallback = onebots.length === 1 ? onebots[0] : undefined;
            let sent = 0;

            for (const id of guilds) {
                if (disposed) break;
                const channel = channels.find((item) => item.id === id);
                if (channel && channel.flag & (Channel.Flag.ignore | Channel.Flag.silent)) continue;

                // 按 Koishi 的频道分配发送，尚无频道记录时用唯一的 OneBot。
                const bot = channel ? ctx.bots[`${channel.platform}:${channel.assignee}`] : fallback;
                if (bot?.status !== Universal.Status.ONLINE) continue;
                const session = bot.session({ type: 'message', guild: { id }, channel: { id, type: Universal.Channel.Type.TEXT } });
                if (!ctx.filter(session)) continue;
                const ids = await bot.broadcast([session], h.text(message));
                sent += ids.length;
            }
            return sent;
        }

        async function poll() {
            if (running || disposed) return;
            running = true;
            try {
                const data = await getSiteUpdate(ctx);
                if (disposed) return;
                const version = data?.version;
                const updates = data?.updates ?? [];
                const title = version ? `📢 sb6657.cn 已更新至 ${version}` : '📢 sb6657.cn 已更新';

                // 缺字段也通知，连续相同的错误只发一次，保留上次完整版本。
                if (!version || !updates.length) {
                    const missing = [!version && '版本号', !updates.length && '更新日志'].filter(Boolean).join('、');
                    const warning = [title, `⚠️ 网站构建信息缺少${missing}`, ...updates].join('\n');
                    if (warning === lastWarning) return;
                    if (await broadcast(warning)) lastWarning = warning;
                    return;
                }
                lastWarning = '';

                const [last] = await ctx.database.get('sb6657_site_update', 1);
                if (disposed) return;

                // 首次只记录版本。所有群共用一条记录，全部发送失败才重试。
                if (last) {
                    if (version.localeCompare(last.version, 'en', { numeric: true }) <= 0) return;
                    const sent = await broadcast([title, ...updates].join('\n'));
                    if (!sent) return;
                }
                await ctx.database.upsert('sb6657_site_update', [{ id: 1, version }]);
            } catch (error) {
                if (!disposed) ctx.logger('sb6657-bot-site-update').warn('检查网站更新失败', error);
            } finally {
                running = false;
            }
        }

        ctx.on('ready', () => {
            ctx.setInterval(poll, 10 * Time.minute);
            void poll();
        });
    });
}
