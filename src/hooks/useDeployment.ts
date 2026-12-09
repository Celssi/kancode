'use client';

import { useEffect, useState } from 'react';
import type { LlmProvider } from '@shared/types';
import { api } from '@/lib/apiClient';

export type DeploymentInfo = {
  runnerExecutor: 'cloud_run' | 'local';
  llmProvider: LlmProvider;
  defaultModel: string;
  maxConcurrentRuns: number;
  ollamaReachable?: boolean;
};

export function useDeployment() {
  const [info, setInfo] = useState<DeploymentInfo | null>(null);
  useEffect(() => {
    void api<DeploymentInfo>('/api/deployment')
      .then(setInfo)
      .catch(() => setInfo(null));
  }, []);
  return info;
}
