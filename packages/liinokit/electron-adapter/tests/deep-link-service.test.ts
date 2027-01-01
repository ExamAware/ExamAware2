import type { DeepLinkPayload } from '@liinokit/contracts';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: {
    isReady: () => true,
    setAsDefaultProtocolClient: vi.fn(),
    on: vi.fn(),
    removeListener: vi.fn()
  }
}));

import { ElectronDeepLinkService } from '../src/deep-link-service.js';

describe('ElectronDeepLinkService dispatch forwarding', () => {
  it('forwards an unhandled renderer-origin dispatch exactly once', async () => {
    const forwarded: DeepLinkPayload[] = [];
    const service = new ElectronDeepLinkService({
      scheme: 'sampleapp',
      logger: { warn: () => undefined, error: () => undefined },
      sendToRenderer: (payload) => {
        forwarded.push(payload);
        return true;
      }
    });
    service.initialize();

    const raw = 'sampleapp://settings/general';
    const result = await service.dispatch(raw);

    expect(result.handled).toBe(false);
    expect(forwarded).toHaveLength(1);
    expect(forwarded[0].raw).toBe(raw);
    service.dispose();
  });
});
