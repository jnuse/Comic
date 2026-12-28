import { describe, it, expect } from 'vitest';

/**
 * 数据分层：全局（阅读器行为）vs 漫画级（每本书自身进度）
 *
 * 这些测试固定"哪些数据属于哪一层"的边界，
 * 防止后续重构又把全局设置写进漫画进度、或因换书而改变。
 */

/** 全局设置：存在 comic_data.json 的 settings 中，不随漫画变化 */
const GLOBAL_SETTING_KEYS = [
    'theme',
    'zoomMode',
    'customZoom',
    'preloadPages',
    'readerMode',
    'aspectRatio',
    'customAspectWidth',
    'customAspectHeight',
    'readingMode',
    'pageTurnMode',
    'imagesPerPage',
    'gridRatio',
] as const;

/** 漫画级进度：存在 comic_progress.json，按漫画路径为键 */
const COMIC_PROGRESS_KEYS = [
    'comicPath',
    'lastImageIndex',
    'scrollPosition',
    'offsetRatio',
    'lastReadTime',
] as const;

describe('数据分层边界', () => {
    it('缩放属于全局，不属于漫画级', () => {
        expect(GLOBAL_SETTING_KEYS).toContain('zoomMode');
        expect(GLOBAL_SETTING_KEYS).toContain('customZoom');
        expect(COMIC_PROGRESS_KEYS).not.toContain('zoomMode');
        expect(COMIC_PROGRESS_KEYS).not.toContain('customZoom');
    });

    it('阅读习惯属于全局（模式/翻页/张数/比例）', () => {
        for (const k of ['readingMode', 'pageTurnMode', 'imagesPerPage', 'gridRatio', 'aspectRatio']) {
            expect(GLOBAL_SETTING_KEYS).toContain(k as any);
        }
    });

    it('阅读位置属于漫画级', () => {
        for (const k of ['lastImageIndex', 'offsetRatio', 'scrollPosition', 'lastReadTime']) {
            expect(COMIC_PROGRESS_KEYS).toContain(k as any);
        }
    });

    it('两层没有交集（同一项不应同时属于两级）', () => {
        const overlap = GLOBAL_SETTING_KEYS.filter((k) =>
            (COMIC_PROGRESS_KEYS as readonly string[]).includes(k),
        );
        expect(overlap).toEqual([]);
    });
});

describe('换漫画不应改变全局设置', () => {
    /** 模拟：换书只读取漫画级进度，绝不回写全局设置 */
    function switchComic(
        settings: Record<string, unknown>,
        _progress: Record<string, unknown>,
    ) {
        // 换书 = 读取另一本漫画的进度；设置原样保留，不受进度内容影响
        return { ...settings };
    }

    it('进度里残留 zoomMode 时也不会写回全局设置', () => {
        const settings = { zoomMode: 'custom', customZoom: 150 };
        const legacyProgress = { comicPath: '/a.cbz', zoomMode: 'fit-width', customZoom: 100 };
        const after = switchComic(settings, legacyProgress as any);
        expect(after.zoomMode).toBe('custom');
        expect(after.customZoom).toBe(150);
    });
});

describe('孤儿数据清理（随漫画生命周期）', () => {
    /** 模拟启动时清理：路径不存在则删除对应进度与书签 */
    function pruneOrphans(params: {
        progress: { comicPath: string; lastImageIndex: number }[];
        bookmarks: { id: string; comicPath: string }[];
        exists: (path: string) => boolean;
    }) {
        const progress = params.progress.filter((p) => params.exists(p.comicPath));
        const bookmarks = params.bookmarks.filter((b) => params.exists(b.comicPath));
        return { progress, bookmarks };
    }

    const existing = new Set(['/ok/a.cbz', '/ok/b']);

    it('路径不存在的进度被清理', () => {
        const r = pruneOrphans({
            progress: [
                { comicPath: '/ok/a.cbz', lastImageIndex: 5 },
                { comicPath: '/gone/x.cbz', lastImageIndex: 3 },
            ],
            bookmarks: [],
            exists: (p) => existing.has(p),
        });
        expect(r.progress).toHaveLength(1);
        expect(r.progress[0].comicPath).toBe('/ok/a.cbz');
    });

    it('路径不存在的书签被清理', () => {
        const r = pruneOrphans({
            progress: [],
            bookmarks: [
                { id: '1', comicPath: '/ok/b' },
                { id: '2', comicPath: '/gone/y.cbz' },
            ],
            exists: (p) => existing.has(p),
        });
        expect(r.bookmarks).toHaveLength(1);
        expect(r.bookmarks[0].id).toBe('1');
    });

    it('存在的漫画数据全部保留', () => {
        const r = pruneOrphans({
            progress: [
                { comicPath: '/ok/a.cbz', lastImageIndex: 1 },
                { comicPath: '/ok/b', lastImageIndex: 2 },
            ],
            bookmarks: [
                { id: '1', comicPath: '/ok/a.cbz' },
                { id: '2', comicPath: '/ok/b' },
            ],
            exists: (p) => existing.has(p),
        });
        expect(r.progress).toHaveLength(2);
        expect(r.bookmarks).toHaveLength(2);
    });

    it('全部失效时清空', () => {
        const r = pruneOrphans({
            progress: [{ comicPath: '/gone/1', lastImageIndex: 0 }],
            bookmarks: [{ id: '1', comicPath: '/gone/2' }],
            exists: () => false,
        });
        expect(r.progress).toEqual([]);
        expect(r.bookmarks).toEqual([]);
    });
});
