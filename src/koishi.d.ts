import 'koishi';

declare module 'koishi' {
    interface Tables {
        sb6657_site_update: {
            id: number;
            version: string;
        };
    }
    interface User {
        usage: Record<string, number>;
    }
    namespace Command {
        interface Config {
            minInterval?: number;
            maxUsage?: number;
        }
    }
}
