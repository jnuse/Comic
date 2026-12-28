/**
 * 测试运行器：极简断言 + 分组/统计，避免引入额外依赖。
 */

const state = {
    pass: 0,
    fail: 0,
    failures: [],
    currentGroup: '',
};

export function group(name) {
    state.currentGroup = name;
    console.log(`\n\x1b[1m${name}\x1b[0m`);
}

export async function test(name, fn) {
    const full = state.currentGroup ? `${state.currentGroup} · ${name}` : name;
    try {
        await fn();
        state.pass++;
        console.log(`  \x1b[32m✓\x1b[0m ${name}`);
    } catch (e) {
        state.fail++;
        state.failures.push({ name: full, error: e instanceof Error ? e.message : String(e) });
        console.log(`  \x1b[31m✗\x1b[0m ${name}`);
        console.log(`      \x1b[31m${e instanceof Error ? e.message : String(e)}\x1b[0m`);
    }
}

export function assert(cond, message) {
    if (!cond) throw new Error(message || '断言失败');
}

export function assertEqual(actual, expected, message) {
    if (actual !== expected) {
        throw new Error(`${message || '值不相等'}: 期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
    }
}

export function assertIncludes(haystack, needle, message) {
    if (!String(haystack).includes(needle)) {
        throw new Error(`${message || '未包含预期内容'}: 期望包含「${needle}」，实际「${String(haystack).slice(0, 300)}」`);
    }
}

export function assertGreaterThan(actual, min, message) {
    if (!(actual > min)) {
        throw new Error(`${message || '数值不够大'}: 期望 > ${min}，实际 ${actual}`);
    }
}

export function summary() {
    console.log(`\n${'='.repeat(56)}`);
    if (state.fail === 0) {
        console.log(`\x1b[32m全部通过：${state.pass} 项\x1b[0m`);
    } else {
        console.log(`\x1b[31m失败 ${state.fail} 项\x1b[0m / 通过 ${state.pass} 项\n`);
        for (const f of state.failures) {
            console.log(`  \x1b[31m✗ ${f.name}\x1b[0m\n    ${f.error}`);
        }
    }
    console.log('='.repeat(56));
    return state.fail;
}

/** 轮询等待条件成立 */
export async function waitFor(fn, timeout = 5000, interval = 100) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
        if (await fn()) return true;
        await new Promise((r) => setTimeout(r, interval));
    }
    return false;
}
