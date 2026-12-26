import { useEffect, useState } from 'react';
import { probeMedia, type MediaProbe } from './media';

export function useMediaProbe(url: string) {
  const [probe, setProbe] = useState<MediaProbe | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    if (!url) {
      setProbe(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setProbe(null);
    probeMedia(url)
      .then((result) => {
        if (alive) setProbe(result);
      })
      .catch(() => {
        if (alive) setProbe(null);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [url]);

  return { probe, loading };
}
