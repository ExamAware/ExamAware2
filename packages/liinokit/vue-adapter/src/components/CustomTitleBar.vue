<template>
  <header
    class="lk-titlebar"
    :class="{ 'lk-titlebar--darwin': platform === 'darwin' }"
    @dblclick="onDoubleClick"
  >
    <div class="lk-titlebar__side lk-titlebar__side--left">
      <slot name="left">
        <span v-if="title" class="lk-titlebar__title">{{ title }}</span>
      </slot>
    </div>
    <div class="lk-titlebar__spacer" />
    <div class="lk-titlebar__side lk-titlebar__side--right">
      <slot name="right">
        <WindowControls />
      </slot>
    </div>
  </header>
</template>

<script setup lang="ts">
import { useWindowControls } from '../composables/useWindowControls';
import WindowControls from './WindowControls.vue';

defineProps<{ title?: string }>();

const { platform, toggleMaximize } = useWindowControls();

const onDoubleClick = () => {
  if (platform.value === 'darwin') return;
  toggleMaximize();
};
</script>

<style scoped>
.lk-titlebar {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 4px 0 10px;
  background: var(--lk-surface-titlebar);
  border-bottom: 1px solid var(--lk-border);
  -webkit-app-region: drag;
  user-select: none;
}

.lk-titlebar__side {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.lk-titlebar__side--left {
  padding-left: 2px;
}

.lk-titlebar--darwin .lk-titlebar__side--left {
  padding-left: 72px;
}

.lk-titlebar__spacer {
  flex: 1;
}

.lk-titlebar__side :deep(.no-drag),
.lk-titlebar__side :deep(button),
.lk-titlebar__side :deep(a) {
  -webkit-app-region: no-drag;
}

.lk-titlebar__title {
  overflow: hidden;
  color: var(--lk-text-primary);
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
