<template>
  <div v-if="showControls" class="lk-window-controls" role="group" aria-label="窗口控制">
    <TButton
      variant="text"
      size="small"
      class="lk-window-control"
      aria-label="最小化"
      title="最小化"
      @click="minimize"
    >
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        <path d="M2 6h8" stroke="currentColor" stroke-width="1" fill="none" />
      </svg>
    </TButton>
    <TButton
      variant="text"
      size="small"
      class="lk-window-control"
      :aria-label="isMaximized ? '还原' : '最大化'"
      :title="isMaximized ? '还原' : '最大化'"
      @click="toggleMaximize"
    >
      <svg v-if="isMaximized" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        <path d="M3.5 1.5h7v7M1.5 3.5h7v7h-7z" stroke="currentColor" stroke-width="1" fill="none" />
      </svg>
      <svg v-else viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        <rect
          x="1.5"
          y="1.5"
          width="9"
          height="9"
          fill="none"
          stroke="currentColor"
          stroke-width="1"
        />
      </svg>
    </TButton>
    <TButton
      variant="text"
      size="small"
      class="lk-window-control lk-window-control--close"
      aria-label="关闭"
      title="关闭"
      @click="close"
    >
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1" fill="none" />
      </svg>
    </TButton>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Button as TButton } from 'tdesign-vue-next';
import { useWindowControls } from '../composables/useWindowControls';

const { platform, platformLoaded, isMaximized, minimize, toggleMaximize, close } =
  useWindowControls();

// macOS keeps its native traffic lights; other platforms draw custom controls.
const showControls = computed(() => platformLoaded.value && platform.value !== 'darwin');
</script>

<style scoped>
.lk-window-controls {
  display: flex;
  align-items: center;
  height: 100%;
  -webkit-app-region: no-drag;
}

.lk-window-control {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 46px;
  height: 32px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  color: var(--lk-text-secondary);
  background: transparent;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;
}

.lk-window-control:hover {
  color: var(--lk-text-primary);
  background-color: var(--lk-surface-hover);
}

.lk-window-control--close:hover {
  color: #fff;
  background-color: #d92b3a;
}

.lk-window-control:focus-visible {
  outline: 2px solid var(--lk-focus);
  outline-offset: -2px;
}

@media (prefers-reduced-motion: reduce) {
  .lk-window-control {
    transition: none;
  }
}
</style>
