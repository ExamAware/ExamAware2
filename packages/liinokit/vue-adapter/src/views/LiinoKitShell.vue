<template>
  <WindowFrame :title="context.title">
    <div class="lk-shell">
      <aside class="lk-shell-sidebar" aria-label="主导航">
        <div class="lk-shell-brand" :title="context.appName">{{ context.appName }}</div>
        <nav class="lk-shell-nav">
          <RouterLink
            v-for="item in navItems"
            :key="item.id"
            :to="item.to"
            class="lk-shell-nav-item"
            :class="{ 'is-active': isActivePath(item.to) }"
          >
            {{ item.label }}
          </RouterLink>
        </nav>
        <div class="lk-shell-sidebar-footer">
          <RouterLink
            :to="{ name: 'settings', params: { page: context.shell.settings.defaultPage } }"
            class="lk-shell-nav-item"
            :class="{ 'is-active': route.name === 'settings' }"
          >
            {{ settingsLabel }}
          </RouterLink>
          <RouterLink
            :to="{ name: 'logs' }"
            class="lk-shell-nav-item"
            :class="{ 'is-active': route.name === 'logs' }"
          >
            {{ logsLabel }}
          </RouterLink>
        </div>
      </aside>
      <main class="lk-shell-main">
        <RouterView />
      </main>
    </div>
  </WindowFrame>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router';
import { useLiinoKit } from '../composables/useLiinoKit';
import { useTheme } from '../composables/useTheme';
import WindowFrame from '../components/WindowFrame.vue';

const context = useLiinoKit();
const route = useRoute();
const router = useRouter();

useTheme({ namespace: context.themeNamespace });

const navItems = ref(context.navigation.list());
const stopNavigation = context.navigation.subscribe(() => {
  navItems.value = context.navigation.list();
});
const settingsLabel = computed(() => context.shell.settings.label ?? context.shell.settings.title);
const logsLabel = computed(() => context.shell.logs.label ?? context.shell.logs.title);

const isActivePath = (to: string) => {
  let path = to;
  try {
    path = router.resolve(to).path;
  } catch {
    path = to;
  }
  if (path === '/') return route.path === '/';
  const normalized = path.replace(/\/+$/, '');
  return route.path === normalized || route.path.startsWith(`${normalized}/`);
};

watch(
  () => route.meta?.title,
  (metaTitle) => {
    if (typeof document === 'undefined') return;
    document.title =
      typeof metaTitle === 'string' && metaTitle
        ? `${metaTitle} - ${context.title}`
        : context.title;
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  stopNavigation();
});
</script>

<style scoped>
.lk-shell {
  display: flex;
  height: 100%;
  min-height: 0;
  background: var(--lk-bg);
}

.lk-shell-sidebar {
  display: flex;
  flex: 0 0 220px;
  flex-direction: column;
  gap: 8px;
  width: 220px;
  padding: 12px 8px;
  border-right: 1px solid var(--lk-border);
  background: var(--lk-surface-sidebar);
  box-sizing: border-box;
}

.lk-shell-brand {
  padding: 6px 10px 12px;
  overflow: hidden;
  color: var(--lk-text-primary);
  font-size: 15px;
  font-weight: 600;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lk-shell-nav {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  overflow-y: auto;
}

.lk-shell-sidebar-footer {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-top: 8px;
  border-top: 1px solid var(--lk-border);
}

.lk-shell-nav-item {
  display: flex;
  align-items: center;
  min-height: 36px;
  padding: 0 10px;
  border-radius: 6px;
  color: var(--lk-text-primary);
  font-size: 14px;
  text-decoration: none;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;
}

.lk-shell-nav-item:hover {
  background: var(--lk-surface-hover);
}

.lk-shell-nav-item.is-active {
  color: var(--lk-accent);
  font-weight: 600;
  background: var(--lk-surface-selected);
}

.lk-shell-nav-item:focus-visible {
  outline: 2px solid var(--lk-focus);
  outline-offset: -2px;
}

.lk-shell-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--lk-bg);
}

.lk-shell-main > :deep(*) {
  flex: 1;
  min-height: 0;
}

@media (max-width: 720px) {
  .lk-shell {
    flex-direction: column;
  }

  .lk-shell-sidebar {
    flex: 0 0 auto;
    flex-direction: row;
    align-items: center;
    gap: 4px;
    width: 100%;
    padding: 6px 8px;
    overflow-x: auto;
    border-right: 0;
    border-bottom: 1px solid var(--lk-border);
  }

  .lk-shell-brand {
    padding: 0 8px 0 4px;
    font-size: 14px;
  }

  .lk-shell-nav,
  .lk-shell-sidebar-footer {
    flex-direction: row;
    flex: 0 0 auto;
    gap: 2px;
    overflow: visible;
  }

  .lk-shell-sidebar-footer {
    padding-top: 0;
    border-top: 0;
  }

  .lk-shell-nav-item {
    min-height: 32px;
    white-space: nowrap;
  }
}

@media (prefers-reduced-motion: reduce) {
  .lk-shell-nav-item {
    transition: none;
  }
}
</style>
