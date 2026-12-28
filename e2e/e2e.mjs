import { startVite, stopVite } from './harness.mjs';
import { summary } from './runner.mjs';

import { run as startup } from './suites/startup.mjs';
import { run as reader } from './suites/reader.mjs';
import { run as modes } from './suites/modes.mjs';
import { run as settings } from './suites/settings.mjs';
import { run as layout } from './suites/layout.mjs';
import { run as ui } from './suites/ui.mjs';

/**
 * 全项目端到端测试。
 *
 * 运行：npm run test:e2e
 * 需要先下载 chromium：npx playwright install chromium
 */

async function main() {
    const only = process.argv[2]; // 可选：只跑某个套件
    console.log('启动 vite...');
    await startVite();
    console.log(`vite 就绪\n`);

    const suites = [
        ['startup', startup],
        ['reader', reader],
        ['modes', modes],
        ['settings', settings],
        ['layout', layout],
        ['ui', ui],
    ];

    const ctx = {};
    try {
        for (const [name, run] of suites) {
            if (only && only !== name) continue;
            await run(ctx);
        }
    } catch (e) {
        console.error('\n测试执行中断:', e);
    } finally {
        stopVite();
    }

    const failed = summary();
    process.exit(failed > 0 ? 1 : 0);
}

main();
