<template>
  <section class="lk-not-found">
    <h1>{{ context.shell.notFoundTitle }}</h1>
    <p>没有找到对应的页面，可能已被移动或删除。</p>
    <RouterLink class="lk-not-found-link" :to="context.shell.home.path">
      {{ backHomeLabel }}
    </RouterLink>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { useLiinoKit } from '../composables/useLiinoKit';

const context = useLiinoKit();
const backHomeLabel = computed(() => `返回${context.shell.home.label ?? context.shell.home.title}`);
</script>

<style scoped>
.lk-not-found {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  padding: 24px;
  color: var(--lk-text-secondary);
  background: var(--lk-bg);
  text-align: center;
  box-sizing: border-box;
}

.lk-not-found h1 {
  margin: 0 0 8px;
  color: var(--lk-text-primary);
  font-size: 22px;
  font-weight: 600;
}

.lk-not-found p {
  margin: 0 0 20px;
  font-size: 14px;
}

.lk-not-found-link {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  padding: 0 16px;
  border: 1px solid var(--lk-border-strong);
  border-radius: 6px;
  color: var(--lk-text-primary);
  font-size: 14px;
  text-decoration: none;
  background: var(--lk-surface);
}

.lk-not-found-link:hover {
  background: var(--lk-surface-hover);
}

.lk-not-found-link:focus-visible {
  outline: 2px solid var(--lk-focus);
  outline-offset: 2px;
}
</style>
