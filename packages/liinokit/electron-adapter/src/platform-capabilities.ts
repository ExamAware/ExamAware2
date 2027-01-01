import type {
  CapabilityAvailability,
  CapabilityId,
  PlatformCapabilities,
  PlatformSnapshot
} from '@liinokit/contracts';

export function createElectronCapabilities(platform: NodeJS.Platform): PlatformCapabilities {
  const ids = new Set<CapabilityId>();
  if (platform !== 'linux') ids.add('window.titlebar.overlay');
  ids.add('window.backdropFilter');
  if (platform === 'darwin' || platform === 'win32') ids.add('startup.autorun');
  ids.add('instance.single');
  ids.add('protocol.customScheme');
  ids.add('app.activateEvent');
  ids.add('app.userModelId');
  ids.add('power.displayWakeLock');
  ids.add('hardware.acceleration');
  return {
    ids,
    has: (id) => ids.has(id),
    availability: (id): CapabilityAvailability =>
      ids.has(id)
        ? { id, available: true }
        : {
            id,
            available: false,
            reason: 'unsupported',
            detail: `Not supported by Electron on ${platform}`
          }
  };
}

export function platformSnapshot(
  capabilities: PlatformCapabilities,
  target = 'electron'
): PlatformSnapshot {
  const ids = Array.from(capabilities.ids);
  return {
    target,
    capabilities: ids,
    availability: ids.map((id) => capabilities.availability(id))
  };
}
