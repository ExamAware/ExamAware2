<template>
  <div class="lk-logs-view">
    <div class="lk-logs-toolbar">
      <TInput v-model="keyword" class="lk-logs-search" placeholder="搜索内容或来源" clearable />
      <TSelect
        v-model="level"
        class="lk-logs-level"
        :options="levelOptions"
        placeholder="级别"
        clearable
      />
      <TSelect
        v-model="source"
        class="lk-logs-source"
        :options="sourceOptions"
        placeholder="来源"
        clearable
      />
      <div class="lk-logs-toolbar-spacer" />
      <TSwitch v-model="followTail" size="small" :label="['跟随滚动']" />
      <TButton
        theme="default"
        :variant="onlyErrors ? 'base' : 'outline'"
        @click="onlyErrors = !onlyErrors"
      >
        仅错误
      </TButton>
      <TButton theme="default" variant="outline" @click="openDirectory">打开日志目录</TButton>
      <TButton theme="danger" variant="outline" @click="clearLogs">清空日志</TButton>
    </div>

    <div ref="listRef" class="lk-logs-scroll">
      <div v-if="loading" class="lk-logs-empty">正在加载日志...</div>
      <div v-else-if="loadError" class="lk-logs-empty lk-logs-error">{{ loadError }}</div>
      <div v-else-if="!filtered.length" class="lk-logs-empty">
        {{ rows.length ? '没有匹配的日志' : '暂无日志' }}
      </div>
      <div v-else class="lk-logs-list">
        <article
          v-for="entry in filtered"
          :key="entry.id"
          class="lk-log-row"
          :class="`lk-log-row--${entry.level}`"
        >
          <div class="lk-log-meta">
            <time class="lk-log-time">{{ formatTime(entry.timestamp) }}</time>
            <TTag size="small" :theme="levelTheme(entry.level)">{{
              entry.level.toUpperCase()
            }}</TTag>
            <span class="lk-log-source" :title="entry.source">{{ entry.source }}</span>
          </div>
          <div class="lk-log-body">
            <pre class="lk-log-message" :class="{ 'is-collapsed': isCollapsed(entry) }">{{
              displayMessage(entry)
            }}</pre>
            <div class="lk-log-actions">
              <TButton variant="text" size="small" @click="toggleExpand(entry.id)">
                {{ isCollapsed(entry) ? '展开' : '收起' }}
              </TButton>
              <TButton variant="text" size="small" @click="copyEntry(entry)">
                {{ copiedId === entry.id ? '已复制' : '复制' }}
              </TButton>
            </div>
          </div>
        </article>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import type { LogEntry, LogLevel } from '@liinokit/contracts';
import {
  Button as TButton,
  Input as TInput,
  MessagePlugin,
  Select as TSelect,
  Switch as TSwitch,
  Tag as TTag
} from 'tdesign-vue-next';
import { useLiinoKit } from '../composables/useLiinoKit';

const MAX_ROWS = 5000;
const COLLAPSED_LIMIT = 280;

const context = useLiinoKit();
const rows = ref<LogEntry[]>([]);
const seen = new Set<string>();
const keyword = ref('');
const level = ref<LogLevel | ''>('');
const source = ref('');
const onlyErrors = ref(false);
const followTail = ref(true);
const expanded = ref(new Set<string>());
const copiedId = ref<string | null>(null);
const loading = ref(true);
const loadError = ref<string | null>(null);
const listRef = ref<HTMLElement | null>(null);

let stopLogs: (() => void) | undefined;
let copyTimer: ReturnType<typeof setTimeout> | undefined;

const levelOptions: Array<{ label: string; value: LogLevel }> = [
  { label: '调试', value: 'debug' },
  { label: '信息', value: 'info' },
  { label: '警告', value: 'warn' },
  { label: '错误', value: 'error' }
];

const sourceOptions = computed(() => {
  const sources = new Set<string>(['main', 'renderer']);
  if (source.value) sources.add(source.value);
  for (const entry of rows.value) {
    if (entry.source) sources.add(entry.source);
  }
  return [...sources].sort().map((value) => ({ label: value, value }));
});

const formatTime = (timestamp: string) => {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? timestamp : date.toLocaleString();
};

const levelTheme = (value: LogLevel): 'default' | 'primary' | 'warning' | 'danger' | 'success' => {
  switch (value) {
    case 'error':
      return 'danger';
    case 'warn':
      return 'warning';
    case 'info':
      return 'primary';
    case 'debug':
      return 'success';
    default:
      return 'default';
  }
};

const prettyText = (input: unknown): string => {
  if (input === undefined) return '';
  if (typeof input === 'string') {
    try {
      return JSON.stringify(JSON.parse(input), null, 2) ?? input;
    } catch {
      return input;
    }
  }
  try {
    return JSON.stringify(input, null, 2) ?? String(input);
  } catch {
    return String(input);
  }
};

const displayMessage = (entry: LogEntry): string => {
  const message = prettyText(entry.message);
  if (entry.detail === undefined) return message;
  return `${message}\n\n${prettyText(entry.detail)}`;
};

const isCollapsed = (entry: LogEntry) => !expanded.value.has(entry.id);

const filtered = computed(() => {
  const keywordText = keyword.value.trim().toLowerCase();
  return rows.value.filter((entry) => {
    if (onlyErrors.value && entry.level !== 'error') return false;
    if (level.value && entry.level !== level.value) return false;
    if (source.value && entry.source !== source.value) return false;
    if (!keywordText) return true;
    const haystack = `${entry.message} ${entry.source} ${prettyText(entry.detail)}`.toLowerCase();
    return haystack.includes(keywordText);
  });
});

const scrollToBottom = () => {
  const element = listRef.value;
  if (element) element.scrollTop = element.scrollHeight;
};

const addEntry = (entry: LogEntry) => {
  if (seen.has(entry.id)) return;
  seen.add(entry.id);
  rows.value.push(entry);
  if (rows.value.length > MAX_ROWS) {
    const removed = rows.value.splice(0, rows.value.length - MAX_ROWS);
    for (const item of removed) seen.delete(item.id);
  }
  if (followTail.value) void nextTick(scrollToBottom);
};

const toggleExpand = (id: string) => {
  const next = new Set(expanded.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  expanded.value = next;
};

const copyEntry = async (entry: LogEntry) => {
  try {
    await navigator.clipboard.writeText(displayMessage(entry));
    copiedId.value = entry.id;
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      copiedId.value = null;
    }, 1200);
  } catch (error) {
    MessagePlugin.error(`复制失败：${error instanceof Error ? error.message : String(error)}`);
  }
};

const clearLogs = async () => {
  try {
    await context.runtime.logging.clear();
    rows.value = [];
    seen.clear();
    expanded.value = new Set();
    MessagePlugin.success('日志已清空');
  } catch (error) {
    MessagePlugin.error(`清空日志失败：${error instanceof Error ? error.message : String(error)}`);
  }
};

const openDirectory = async () => {
  try {
    await context.runtime.logging.openDirectory();
  } catch (error) {
    MessagePlugin.error(
      `打开日志目录失败：${error instanceof Error ? error.message : String(error)}`
    );
  }
};

watch(followTail, (enabled) => {
  if (enabled) void nextTick(scrollToBottom);
});

stopLogs = context.runtime.logging.subscribe(addEntry);
void (async () => {
  try {
    const initial = await context.runtime.logging.list();
    for (const entry of initial) addEntry(entry);
    if (followTail.value) await nextTick(scrollToBottom);
  } catch (error) {
    loadError.value = `加载日志失败：${error instanceof Error ? error.message : String(error)}`;
  } finally {
    loading.value = false;
  }
})();

onBeforeUnmount(() => {
  stopLogs?.();
  if (copyTimer) clearTimeout(copyTimer);
});
</script>

<style scoped>
.lk-logs-view {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--lk-bg);
}

.lk-logs-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--lk-border);
  background: var(--lk-surface);
}

.lk-logs-search {
  width: 240px;
}

.lk-logs-level {
  width: 120px;
}

.lk-logs-source {
  width: 130px;
}

.lk-logs-toolbar-spacer {
  flex: 1;
  min-width: 0;
}

.lk-logs-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 10px 12px;
}

.lk-logs-empty {
  padding: 32px 8px;
  color: var(--lk-text-secondary);
  font-size: 13px;
  text-align: center;
}

.lk-logs-error {
  color: var(--lk-danger);
}

.lk-logs-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.lk-log-row {
  display: flex;
  gap: 12px;
  padding: 8px 10px;
  border: 1px solid var(--lk-border);
  border-left: 3px solid var(--lk-border-strong);
  border-radius: 6px;
  background: var(--lk-surface);
}

.lk-log-row--error {
  border-left-color: var(--lk-danger);
}

.lk-log-row--warn {
  border-left-color: var(--lk-warning);
}

.lk-log-row--info {
  border-left-color: var(--lk-accent);
}

.lk-log-row--debug {
  border-left-color: var(--lk-success);
}

.lk-log-meta {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  width: 148px;
  min-width: 0;
}

.lk-log-time {
  color: var(--lk-text-secondary);
  font-size: 12px;
  line-height: 1.4;
  word-break: break-word;
}

.lk-log-source {
  max-width: 100%;
  overflow: hidden;
  color: var(--lk-text-secondary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lk-log-body {
  flex: 1;
  min-width: 0;
}

.lk-log-message {
  margin: 0;
  color: var(--lk-text-primary);
  font-family:
    ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New',
    monospace;
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
}

.lk-log-message.is-collapsed {
  position: relative;
  max-height: 4.5em;
  overflow: hidden;
}

.lk-log-message.is-collapsed::after {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 1.2em;
  background: linear-gradient(180deg, transparent, var(--lk-surface));
  content: '';
}

.lk-log-actions {
  display: flex;
  gap: 4px;
  margin-top: 4px;
}

@media (max-width: 720px) {
  .lk-logs-search {
    width: 100%;
  }

  .lk-logs-level,
  .lk-logs-source {
    flex: 1;
    width: auto;
  }

  .lk-log-row {
    flex-direction: column;
    gap: 6px;
  }

  .lk-log-meta {
    flex-direction: row;
    align-items: center;
    width: auto;
  }
}
</style>
