<template>
  <TLayout class="lk-settings-shell">
    <TAside width="220px" class="lk-settings-sider">
      <TMenu :value="active ?? ''" class="lk-settings-menu" @change="onChange">
        <TMenuItem v-for="page in pages" :key="page.id" :value="page.id">
          {{ page.label }}
        </TMenuItem>
      </TMenu>
    </TAside>
    <TContent class="lk-settings-content">
      <Transition name="lk-settings-fade" mode="out-in">
        <div v-if="currentPage" :key="currentPage.id" class="lk-settings-page-host">
          <component :is="currentPage.component" />
        </div>
      </Transition>
      <div v-if="!currentPage" class="lk-settings-empty">
        <span v-if="loadError" class="lk-settings-error">{{ loadError }}</span>
        <span v-else-if="loading">正在加载...</span>
        <span v-else>暂无可用设置页面</span>
      </div>
    </TContent>
  </TLayout>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef, watch, type Component } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  Aside as TAside,
  Content as TContent,
  Layout as TLayout,
  Menu as TMenu,
  MenuItem as TMenuItem
} from 'tdesign-vue-next';
import { useLiinoKit } from '../composables/useLiinoKit';

interface LoadedSettingsPage {
  id: string;
  component: Component;
}

const context = useLiinoKit();
const { settings: registry } = context;
const router = useRouter();
const route = useRoute();

const pages = ref(registry.list());
const active = ref<string | null>(null);
const currentPage = shallowRef<LoadedSettingsPage | null>(null);
const loadError = ref<string | null>(null);
const loading = ref(false);
let loadToken = 0;

const stopRegistry = registry.subscribe(() => {
  pages.value = registry.list();
});

const ensureActiveFromRoute = () => {
  const requested = typeof route.params.page === 'string' ? route.params.page : '';
  const defaultPage = context.shell.settings.defaultPage;
  const fallback = registry.get(defaultPage) ? defaultPage : (pages.value[0]?.id ?? null);
  const id = requested || fallback;
  if (id !== active.value) active.value = id;
};

const loadCurrent = async () => {
  const id = active.value;
  const token = ++loadToken;
  loadError.value = null;
  if (!id) {
    currentPage.value = null;
    loading.value = false;
    return;
  }
  const meta = registry.get(id);
  if (!meta) {
    currentPage.value = null;
    loading.value = false;
    loadError.value = `未找到设置页面：${id}`;
    return;
  }
  if (currentPage.value?.id === id) {
    loading.value = false;
    return;
  }
  loading.value = true;
  try {
    const component = await registry.resolve(id);
    if (token !== loadToken || active.value !== id) return;
    if (!component) {
      currentPage.value = null;
      loadError.value = `未找到设置页面：${id}`;
      return;
    }
    currentPage.value = { id, component };
  } catch (error) {
    if (token !== loadToken || active.value !== id) return;
    currentPage.value = null;
    loadError.value = `加载设置页面失败：${error instanceof Error ? error.message : String(error)}`;
  } finally {
    if (token === loadToken) loading.value = false;
  }
};

const onChange = (value: unknown) => {
  const page = String(value);
  if (!page || page === active.value) return;
  void router.replace({ name: 'settings', params: { page } });
};

watch(
  () => route.fullPath,
  () => ensureActiveFromRoute()
);
watch(active, () => {
  void loadCurrent();
});
watch(pages, () => {
  ensureActiveFromRoute();
  void loadCurrent();
});

onBeforeUnmount(() => {
  stopRegistry();
});
ensureActiveFromRoute();
void loadCurrent();
</script>

<style scoped>
.lk-settings-shell {
  height: 100%;
  min-height: 0;
  background: var(--lk-bg);
}

.lk-settings-sider {
  border-right: 1px solid var(--lk-border);
  background: var(--lk-surface-sidebar);
}

.lk-settings-menu {
  height: 100%;
}

.lk-settings-sider :deep(.t-default-menu__inner) {
  padding-top: 8px !important;
  padding-bottom: 8px !important;
}

.lk-settings-content {
  height: 100%;
  overflow: auto;
  background: var(--lk-bg);
}

.lk-settings-page-host {
  min-height: 100%;
  box-sizing: border-box;
}

.lk-settings-empty {
  padding: 24px;
  color: var(--lk-text-secondary);
  font-size: 13px;
}

.lk-settings-error {
  color: var(--lk-danger);
}

.lk-settings-fade-enter-from {
  opacity: 0;
  transform: translateY(6px);
}

.lk-settings-fade-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

.lk-settings-fade-enter-active,
.lk-settings-fade-leave-active {
  transition:
    opacity 160ms cubic-bezier(0.2, 0.8, 0.2, 1),
    transform 160ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.lk-settings-fade-leave-active {
  transition-duration: 140ms;
}

@media (prefers-reduced-motion: reduce) {
  .lk-settings-fade-enter-from,
  .lk-settings-fade-leave-to {
    transform: none;
  }

  .lk-settings-fade-enter-active,
  .lk-settings-fade-leave-active {
    transition: opacity 120ms linear;
  }
}
</style>
