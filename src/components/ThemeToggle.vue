<template>
    <button class="theme-toggle" @click="toggleTheme" :title="`当前: ${themeLabel}`">
        <Icon :name="themeIcon" :size="20" />
    </button>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useSettingsStore } from '../stores';
import type { Theme } from '../types';
import Icon from './Icon.vue';
import type { IconName } from './icons';

const settingsStore = useSettingsStore();

const themes: Theme[] = ['light', 'dark', 'system'];

const themeIcon = computed<IconName>(() => {
    switch (settingsStore.settings.theme) {
        case 'light':
            return 'sun';
        case 'dark':
            return 'moon';
        case 'system':
            return 'monitor';
        default:
            return 'sun';
    }
});

const themeLabel = computed(() => {
    switch (settingsStore.settings.theme) {
        case 'light':
            return '浅色模式';
        case 'dark':
            return '深色模式';
        case 'system':
            return '跟随系统';
        default:
            return '浅色模式';
    }
});

function toggleTheme() {
    const currentIndex = themes.indexOf(settingsStore.settings.theme);
    const nextIndex = (currentIndex + 1) % themes.length;
    settingsStore.setTheme(themes[nextIndex]);
}
</script>

<style scoped>
.theme-toggle {
    width: 40px;
    height: 40px;
    border: none;
    background-color: var(--btn-bg);
    border-radius: var(--radius-md);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background-color 0.15s;
}

.theme-toggle:hover {
    background-color: var(--btn-hover-bg);
}
</style>
