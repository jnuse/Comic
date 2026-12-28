<template>
  <!--
        侧栏面板的公共外壳：浮层定位 + 标题栏 + 可滚动内容区。
        rootClass 用于保留各面板原有的语义类名（settings-panel / bookmarks-panel），
        便于样式与测试选择器继续按面板定位。
    -->
  <aside class="side-panel" :class="rootClass">
    <div class="panel-header">
      <h3>
        <slot name="title-icon" />
        <span>{{ title }}</span>
      </h3>
      <button class="close-btn" @click="$emit('close')" title="关闭">
        <Icon name="x" :size="16" />
      </button>
    </div>
    <div class="panel-body" :class="{ 'is-dense': dense }">
      <slot />
    </div>
  </aside>
</template>

<script setup lang="ts">
import Icon from './Icon.vue';
withDefaults(
  defineProps<{
    title: string;
    /** 附加到根节点的类名，保留各面板原有语义 */
    rootClass?: string;
    /** 内容区使用更紧凑的内边距 */
    dense?: boolean;
  }>(),
  { rootClass: "", dense: false },
);

defineEmits<{
  (e: "close"): void;
}>();
</script>

<style scoped>
.side-panel {
  /*
     * 浮层定位：作为 flex 兄弟节点会挤占阅读区宽度，
     * 宽度变化会让 fit-width 下的所有图片重新排版，
     * 导致当前显示的图片"跳走"。改为叠加在主内容之上，
     * 阅读区尺寸保持不变。
     */
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 1500;
  width: 320px;
  background-color: var(--panel-bg);
  border-left: 1px solid var(--border-color);
  box-shadow: var(--shadow-panel);
  display: flex;
  flex-direction: column;
  height: 100%;
  color: var(--text-color);
}

.panel-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px;
  border-bottom: 1px solid var(--border-color);
  flex: 0 0 auto;
}

.panel-header h3 {
  margin: 0;
  font-size: 16px;
  display: flex;
  align-items: center;
  gap: 7px;
}

/* 标题图标用弱化色，不与标题文字抢注意力 */
.panel-header h3 :deep(.icon) {
  color: var(--text-muted);
}

.close-btn {
  background: none;
  border: none;
  font-size: 18px;
  cursor: pointer;
  opacity: 0.6;
  transition: opacity 0.15s;
  padding: 4px;
  border-radius: var(--radius-sm);
}

.close-btn:hover {
  opacity: 1;
  background-color: var(--hover-bg);
}

.panel-body {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
}

.panel-body.is-dense {
  padding: 8px;
}
</style>
