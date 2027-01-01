<template>
  <div class="lk-window-frame">
    <CustomTitleBar v-if="showTitlebar" :title="title">
      <template v-if="$slots['titlebar-left']" #left>
        <slot name="titlebar-left" />
      </template>
      <template v-if="$slots['titlebar-right']" #right>
        <slot name="titlebar-right" />
      </template>
    </CustomTitleBar>
    <div class="lk-window-content">
      <slot />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { useLiinoKit } from '../composables/useLiinoKit';
import CustomTitleBar from './CustomTitleBar.vue';

const props = defineProps<{ title?: string }>();
const route = useRoute();
const context = useLiinoKit();
const showTitlebar = computed(() => route.meta?.hideTitlebar !== true);

const documentTitle = ref(typeof document !== 'undefined' ? document.title : undefined);
let titleObserver: MutationObserver | undefined;

onMounted(() => {
  const titleElement = document.querySelector('title');
  if (!titleElement) return;
  titleObserver = new MutationObserver(() => {
    documentTitle.value = document.title;
  });
  titleObserver.observe(titleElement, { childList: true, characterData: true, subtree: true });
});

onBeforeUnmount(() => {
  titleObserver?.disconnect();
});

const title = computed(() => {
  const metaTitle = route.meta?.title;
  if (typeof metaTitle === 'string' && metaTitle) return `${metaTitle} - ${context.title}`;
  return documentTitle.value || props.title || context.title;
});
</script>

<style scoped>
.lk-window-frame {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--lk-bg);
  color: var(--lk-text-primary);
}

.lk-window-content {
  flex: 1;
  min-height: 0;
}
</style>
