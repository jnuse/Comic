import { ref, computed } from 'vue';

/**
 * 全局错误收集。
 *
 * 打包后的 exe 没有开发者工具，控制台日志看不到，
 * 因此把关键错误直接呈现在界面上，便于定位问题。
 */
export interface AppError {
    id: number;
    time: number;
    scope: string;
    message: string;
    detail?: string;
}

const errors = ref<AppError[]>([]);
let nextId = 1;

/** 最多保留多少条，避免刷屏 */
const MAX_ERRORS = 20;

export function useErrorLog() {
    function report(scope: string, error: unknown, detail?: string) {
        const message =
            error instanceof Error
                ? error.message
                : typeof error === 'string'
                  ? error
                  : JSON.stringify(error);

        errors.value.unshift({
            id: nextId++,
            time: Date.now(),
            scope,
            message: message || '未知错误',
            detail,
        });

        if (errors.value.length > MAX_ERRORS) {
            errors.value.length = MAX_ERRORS;
        }

        // 同时保留控制台输出，便于开发模式排查
        console.error(`[${scope}]`, error, detail ?? '');
    }

    function clear() {
        errors.value = [];
    }

    function dismiss(id: number) {
        errors.value = errors.value.filter((e) => e.id !== id);
    }

    const hasErrors = computed(() => errors.value.length > 0);

    return { errors, hasErrors, report, clear, dismiss };
}
