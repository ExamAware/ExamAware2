import { ref, computed, readonly, watch } from 'vue';
import type { ExamConfig } from '@dsz-examaware/core';
import { ExamTaskQueue } from '../utils/taskQueue';
import { ExamDataProcessor } from '../utils/dataProcessor';
import type { ExamInfo, PlayerConfig, PlayerEventHandlers, PlayerState } from '../types';
import type { TimeProvider, IExamConfigService } from './interfaces';
import type { IReminderService } from './reminder';

const POST_EXAM_SWITCH_DELAY_MS = 60_000;

export class ExamPlayerCore {
  readonly state = ref<PlayerState>({
    currentExamIndex: 0,
    loading: false,
    loaded: false,
    error: null
  });
  readonly examConfig = ref<ExamConfig | null>(null);
  private readonly canonicalExamInfos = ref<ExamInfo[]>([]);
  readonly sortedExamInfos = computed(() => readonly(this.canonicalExamInfos.value));
  readonly currentTime = ref<number>(0);

  private readonly timeProvider: TimeProvider;
  private readonly events: PlayerEventHandlers;
  private readonly configSvc: IExamConfigService;
  private timeInterval: NodeJS.Timeout | null = null;
  private timeChangeSubscribed = false;
  private readonly queue: ExamTaskQueue;
  private readonly reminder?: IReminderService;
  private readonly handleTimeChange = () => {
    this.currentTime.value = this.timeProvider.getCurrentTime();
    this.queue.updateTimeProvider(this.timeProvider.getCurrentTime);
  };

  // 订阅/Hook
  private onStateChangeCbs: Array<(s: Readonly<PlayerState>) => void> = [];
  private onExamChangeCbs: Array<(oldIdx: number, newIdx: number) => void> = [];

  constructor(
    config: ExamConfig | null,
    playerCfg: PlayerConfig,
    timeProvider: TimeProvider,
    events: PlayerEventHandlers,
    configSvc: IExamConfigService,
    opts?: { reminder?: IReminderService; schedulerFactory?: () => ExamTaskQueue }
  ) {
    this.timeProvider = timeProvider;
    this.events = events;
    this.configSvc = configSvc;
    this.currentTime.value = this.timeProvider.getCurrentTime();
    this.queue = opts?.schedulerFactory
      ? opts.schedulerFactory()
      : new ExamTaskQueue(this.timeProvider.getCurrentTime);
    this.reminder = opts?.reminder;
    this.examConfig.value = config;
    this.canonicalExamInfos.value = config ? this.configSvc.getSortedConfig(config).examInfos : [];

    // 定期推进 currentTime
    watch(this.currentTime, () => {
      if (this.examConfig.value?.examInfos && this.state.value.loaded) {
        if (this.currentTime.value % 30000 < 1000) this.updateCurrentExam();
      }
    });

    // 派发状态变化
    watch(
      this.state,
      (_s) => {
        const v = this.state.value;
        const clone = {
          currentExamIndex: v.currentExamIndex,
          loading: v.loading,
          loaded: v.loaded,
          error: v.error,
          errorDetails: v.errorDetails
            ? {
                isValid: v.errorDetails.isValid,
                errors: [...v.errorDetails.errors],
                warnings: [...v.errorDetails.warnings]
              }
            : v.errorDetails
        };
        this.onStateChangeCbs.forEach((cb) => cb(clone));
      },
      { deep: true }
    );
  }

  // 计算属性（与原逻辑保持一致）
  readonly currentExam = computed(() => {
    const idx = this.state.value.currentExamIndex;
    const list = this.canonicalExamInfos.value;
    if (idx < 0 || idx >= list.length) return null;
    return list[idx];
  });

  readonly examStatus = computed(() =>
    ExamDataProcessor.getExamStatus(this.currentExam.value, this.currentTime.value)
  );
  readonly currentExamName = computed(() => this.currentExam.value?.name || '暂无考试');
  readonly currentExamTimeRange = computed(() =>
    ExamDataProcessor.getExamTimeRange(this.currentExam.value)
  );
  readonly remainingTime = computed(() =>
    ExamDataProcessor.getRemainingTimeText(this.currentExam.value, this.currentTime.value)
  );
  readonly formattedCurrentTime = computed(() =>
    ExamDataProcessor.formatCurrentTime(this.currentTime.value)
  );
  readonly formattedExamInfos = computed(() =>
    ExamDataProcessor.formatSortedExamInfos(this.canonicalExamInfos.value, this.currentTime.value)
  );

  start() {
    if (this.timeInterval) return;
    this.timeInterval = setInterval(() => {
      this.currentTime.value = this.timeProvider.getCurrentTime();
    }, 1000);
    this.queue.start();
    if (
      this.timeProvider.onTimeChange &&
      this.timeProvider.offTimeChange &&
      !this.timeChangeSubscribed
    ) {
      this.timeProvider.onTimeChange(this.handleTimeChange);
      this.timeChangeSubscribed = true;
    }
  }

  stop() {
    if (this.timeInterval) {
      clearInterval(this.timeInterval);
      this.timeInterval = null;
    }
    if (this.timeChangeSubscribed && this.timeProvider.offTimeChange) {
      this.timeProvider.offTimeChange(this.handleTimeChange);
      this.timeChangeSubscribed = false;
    }
    this.queue.stop();
  }

  updateConfig(newConfig: ExamConfig | null): boolean {
    if (!newConfig) {
      this.state.value.error = '配置为空';
      this.state.value.errorDetails = { isValid: false, errors: ['配置对象为 null'], warnings: [] };
      this.state.value.loaded = false;
      this.queue.clear();
      return false;
    }
    if (!this.configSvc.validate(newConfig)) {
      this.state.value.error = '配置验证失败';
      this.state.value.errorDetails = {
        isValid: false,
        errors: ['validateExamConfig 返回 false'],
        warnings: []
      };
      this.state.value.loaded = false;
      this.queue.clear();
      return false;
    }
    if (this.configSvc.hasOverlap(newConfig)) {
      this.state.value.error = '考试时间存在重叠';
      this.state.value.errorDetails = {
        isValid: false,
        errors: ['hasExamTimeOverlap 返回 true'],
        warnings: []
      };
      this.state.value.loaded = false;
      this.queue.clear();
      return false;
    }
    this.examConfig.value = newConfig;
    this.canonicalExamInfos.value = this.configSvc.getSortedConfig(newConfig).examInfos;
    this.state.value.error = null;
    this.state.value.loaded = true;
    this.updateCurrentExam();

    this.queue.createTasksForConfig(newConfig, {
      onExamStart: (exam: ExamInfo) => {
        this.currentTime.value = this.timeProvider.getCurrentTime();
        this.updateCurrentExam();
        this.events.onExamStart?.(exam);
        this.reminder?.showColorfulAlert({ title: '考试开始', themeBaseColor: '#2ecc71' });
      },
      onExamEnd: (exam: ExamInfo) => {
        this.currentTime.value = this.timeProvider.getCurrentTime();
        this.events.onExamEnd?.(exam);
        this.reminder?.showColorfulAlert({ title: '考试结束', themeBaseColor: '#ff3b30' });
        this.updateCurrentExam();
      },
      onExamAlert: (exam: ExamInfo, alertTime: number) => {
        this.events.onExamAlert?.(exam, alertTime);
        this.reminder?.showColorfulAlert({ title: '考试即将结束', themeBaseColor: '#f1c40f' });
      },
      onExamSwitch: this.events.onExamSwitch
    });

    this.queue.start();
    return true;
  }

  updateCurrentExam() {
    if (!this.examConfig.value?.examInfos) return;
    const sorted = this.canonicalExamInfos.value;
    if (!sorted.length) return;

    let targetIndex = sorted.length - 1;
    const inProgressIndex = sorted.findIndex((exam) => {
      const start = this.configSvc.parse(exam.start).getTime();
      const end = this.configSvc.parse(exam.end).getTime();
      return this.currentTime.value >= start && this.currentTime.value < end;
    });
    if (inProgressIndex >= 0) {
      targetIndex = inProgressIndex;
    } else {
      const recentlyEndedIndex = sorted.findIndex((exam) => {
        const end = this.configSvc.parse(exam.end).getTime();
        return (
          this.currentTime.value >= end && this.currentTime.value < end + POST_EXAM_SWITCH_DELAY_MS
        );
      });
      if (recentlyEndedIndex >= 0) {
        targetIndex = recentlyEndedIndex;
      } else {
        const nextIndex = sorted.findIndex(
          (exam) => this.currentTime.value < this.configSvc.parse(exam.start).getTime()
        );
        if (nextIndex >= 0) targetIndex = nextIndex;
      }
    }
    const oldIndex = this.state.value.currentExamIndex;
    const oldExam = sorted[oldIndex];
    if (oldExam?.end) {
      const endMs = this.configSvc.parse(oldExam.end).getTime();
      if (
        this.currentTime.value >= endMs + POST_EXAM_SWITCH_DELAY_MS &&
        oldIndex < sorted.length - 1
      ) {
        targetIndex = Math.max(targetIndex, oldIndex + 1);
      }
    }
    this.state.value.currentExamIndex = targetIndex;
    if (oldIndex !== targetIndex && this.events.onExamSwitch) {
      const newExam = sorted[targetIndex];
      this.events.onExamSwitch(oldExam, newExam);
    }
    if (oldIndex !== targetIndex) {
      this.onExamChangeCbs.forEach((cb) => cb(oldIndex, targetIndex));
    }
  }

  switchToExam(index: number): boolean {
    if (index < 0 || index >= this.canonicalExamInfos.value.length) return false;
    const oldIndex = this.state.value.currentExamIndex;
    this.state.value.currentExamIndex = index;
    if (this.events.onExamSwitch && oldIndex !== index) {
      const oldExam = this.canonicalExamInfos.value[oldIndex];
      const newExam = this.canonicalExamInfos.value[index];
      this.events.onExamSwitch(oldExam, newExam);
    }
    return true;
  }

  // 暴露只读视图
  view() {
    return {
      state: readonly(this.state),
      examConfig: readonly(this.examConfig),
      currentTime: readonly(this.currentTime),
      currentExam: this.currentExam,
      sortedExamInfos: this.sortedExamInfos,
      formattedExamInfos: this.formattedExamInfos,
      examStatus: this.examStatus,
      currentExamName: this.currentExamName,
      currentExamTimeRange: this.currentExamTimeRange,
      remainingTime: this.remainingTime,
      formattedCurrentTime: this.formattedCurrentTime
    };
  }

  taskQueueApi() {
    return {
      getTaskCount: () => this.queue.getTaskCount(),
      getTaskDetails: () => this.queue.getTaskDetails(),
      getPendingTasks: () => this.queue.getPendingTasks(),
      clear: () => this.queue.clear(),
      start: () => this.queue.start(),
      stop: () => this.queue.stop()
    };
  }

  // 序列化/反序列化：用于热重载或持久化
  serialize() {
    return {
      state: this.state.value,
      currentTime: this.currentTime.value
    };
  }

  rehydrate(payload: { state?: Partial<PlayerState>; currentTime?: number }) {
    if (payload.state) {
      this.state.value = { ...this.state.value, ...payload.state };
    }
    if (typeof payload.currentTime === 'number') {
      this.currentTime.value = payload.currentTime;
    }
    this.updateCurrentExam();
  }

  // Hook/订阅
  onStateChange(cb: (s: Readonly<PlayerState>) => void) {
    this.onStateChangeCbs.push(cb);
    return () => {
      this.onStateChangeCbs = this.onStateChangeCbs.filter((x) => x !== cb);
    };
  }

  onExamChange(cb: (oldIdx: number, newIdx: number) => void) {
    this.onExamChangeCbs.push(cb);
    return () => {
      this.onExamChangeCbs = this.onExamChangeCbs.filter((x) => x !== cb);
    };
  }
}
