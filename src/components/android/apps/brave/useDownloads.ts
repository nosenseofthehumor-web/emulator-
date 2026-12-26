import { useEffect, useState } from 'react';
import { downloadManager, type DownloadJob } from './media';

export function useDownloadJobs(): DownloadJob[] {
  const [jobs, setJobs] = useState<DownloadJob[]>(() => downloadManager.getJobs());
  useEffect(() => {
    return downloadManager.subscribe(() => setJobs(downloadManager.getJobs()));
  }, []);
  return jobs;
}
