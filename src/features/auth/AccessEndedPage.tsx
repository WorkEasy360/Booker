import { ShieldAlert, ExternalLink, RotateCw, LogOut } from 'lucide-react';
import { ProductLogo } from '@/components/brand';
import { useAuth } from '@/contexts/AuthContext';
import { useWorkeasy360Config } from '@/hooks/useWorkeasy360Config';
import { forgetBusiness } from '@/hooks/useBusiness';
import { accessEndedMessage, offersStore } from '@/lib/workeasy360';
import { PRODUCT_NAME } from '@/lib/brand';

/**
 * WorkEasy360 ended the organization's access during a session (integration guide section 7): one page says what
 * happened, offers the WorkEasy360 Store when that is the way forward (no product, an ended subscription, no seat),
 * Try again (the server asks WorkEasy360 again) and Sign out.
 */
export default function AccessEndedPage({ reason }: { reason: string | null | undefined }) {
  const { retrySession, logout } = useAuth();
  const config = useWorkeasy360Config();
  const storeUrl = config?.storeUrl ?? null;

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#F6F8FB] px-4">
      <div role="alert" className="w-full max-w-md bg-white rounded-2xl border border-border shadow-card p-8 text-center">
        <ProductLogo size="md" className="mx-auto mb-6" />
        <ShieldAlert className="w-10 h-10 mx-auto text-amber-500 mb-3" aria-hidden="true" />
        <h1 className="text-xl font-semibold text-text-primary mb-2">Access to {PRODUCT_NAME} has ended</h1>
        <p className="text-sm text-text-secondary mb-6">{accessEndedMessage(reason)}</p>
        <div className="flex flex-col gap-2.5">
          {storeUrl && offersStore(null, reason) && (
            <a href={storeUrl} className="inline-flex items-center justify-center gap-2 h-11 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-primary-dark">
              <ExternalLink className="w-4 h-4" aria-hidden="true" />Open the WorkEasy360 Store
            </a>
          )}
          <button type="button" onClick={retrySession} className="inline-flex items-center justify-center gap-2 h-11 rounded-xl border border-border text-sm font-semibold text-text-primary hover:bg-gray-50">
            <RotateCw className="w-4 h-4" aria-hidden="true" />Try again
          </button>
          <button type="button" onClick={() => { forgetBusiness(); void logout(); }} className="inline-flex items-center justify-center gap-2 h-11 rounded-xl text-sm font-semibold text-red-600 hover:bg-red-50">
            <LogOut className="w-4 h-4" aria-hidden="true" />Sign out
          </button>
        </div>
      </div>
    </main>
  );
}
