import { useEffect, useState } from 'react';
import { getWorkeasy360SignIn, type Workeasy360SignIn } from '@/api/client';

/**
 * WorkEasy360 sign-in settings from the server, asked once per page load. undefined while loading; null when they could
 * not be read, which counts as "WorkEasy360 sign-in is not offered" (password sign-in keeps working).
 */
export function useWorkeasy360Config(): Workeasy360SignIn | null | undefined {
  const [config, setConfig] = useState<Workeasy360SignIn | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    getWorkeasy360SignIn().then(c => { if (live) setConfig(c); }).catch(() => { if (live) setConfig(null); });
    return () => { live = false; };
  }, []);
  return config;
}
