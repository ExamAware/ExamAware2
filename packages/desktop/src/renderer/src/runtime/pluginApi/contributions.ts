import { shallowRef, type ShallowRef } from 'vue'
import { ContributionRegistry as LiinoKitContributionRegistry } from '@liinokit/host/contributions'
import type {
  ControlBindingContribution,
  PlayerThemeContribution,
  PlayerToolbarContribution,
  QuickStartActionContribution,
  QuickStartPanelContribution,
  QuickStartSchedulePresetContribution,
  QuickStartSubjectContribution,
  QuickStartWordsContribution
} from '@dsz-examaware/plugin-sdk'

export interface PluginMenuContribution {
  id: string
  label: string
  order?: number
  action(): void | Promise<void>
}

const CONTRIBUTION_KIND = 'app.contribution'
const CONTRIBUTION_OWNER = 'app'
const CONTRIBUTION_SCOPE = 'app' as const

class ContributionRegistry<T extends { id: string; order?: number }> {
  private readonly registry = new LiinoKitContributionRegistry<string, T>()
  readonly items: ShallowRef<readonly T[]> = shallowRef([])

  constructor() {
    this.registry.subscribe(() => this.publish())
  }

  register(entry: T) {
    if (
      this.registry
        .list(CONTRIBUTION_KIND, CONTRIBUTION_SCOPE)
        .some(({ payload }) => payload.id === entry.id)
    ) {
      throw new Error(`Contribution already registered: ${entry.id}`)
    }
    const disposable = this.registry.register({
      kind: CONTRIBUTION_KIND,
      owner: CONTRIBUTION_OWNER,
      id: entry.id,
      order: entry.order,
      scope: CONTRIBUTION_SCOPE,
      payload: entry
    })
    return () => {
      disposable.dispose()
    }
  }

  list() {
    return this.items.value
  }

  private publish() {
    this.items.value = this.registry
      .list(CONTRIBUTION_KIND, CONTRIBUTION_SCOPE)
      .map(({ payload }) => payload)
  }
}

export const playerToolbarContributions = new ContributionRegistry<PlayerToolbarContribution>()
export const playerThemeContributions = new ContributionRegistry<PlayerThemeContribution>()
export const controlBindingContributions = new ContributionRegistry<ControlBindingContribution>()
export const pluginMenuContributions = new ContributionRegistry<PluginMenuContribution>()
export const quickStartSubjectContributions =
  new ContributionRegistry<QuickStartSubjectContribution>()
export const quickStartSchedulePresetContributions =
  new ContributionRegistry<QuickStartSchedulePresetContribution>()
export const quickStartWordContributions = new ContributionRegistry<QuickStartWordsContribution>()
export const quickStartActionContributions =
  new ContributionRegistry<QuickStartActionContribution>()
export const quickStartPanelContributions = new ContributionRegistry<QuickStartPanelContribution>()
