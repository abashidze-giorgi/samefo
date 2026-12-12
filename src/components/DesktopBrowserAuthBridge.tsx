import React, { useRef, useState } from 'react';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { ExternalLink, LogIn, X } from 'lucide-react';
import { auth, googleProvider } from '../firebase/client.ts';

export interface DesktopBrowserAuthParams {
  port: number;
  state: string;
}

export function parseDesktopBrowserAuthParams(): DesktopBrowserAuthParams | null {
  if (typeof window === 'undefined' || window.feodalebiDesktop) {
    return null;
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const rawPort = params.get('desktop_auth_port')?.trim() ?? '';
    const rawState = params.get('desktop_auth_state')?.trim() ?? '';
    if (!/^\d{4,5}$/.test(rawPort)) return null;
    const port = Number.parseInt(rawPort, 10);
    if (!Number.isFinite(port) || port < 1024 || port > 65535) return null;
    if (!/^[a-zA-Z0-9_-]{8,128}$/.test(rawState)) return null;
    return { port, state: rawState };
  } catch {
    return null;
  }
}

interface DesktopBrowserAuthBridgeProps {
  port: number;
  state: string;
}

export const DesktopBrowserAuthBridge: React.FC<DesktopBrowserAuthBridgeProps> = ({
  port,
  state,
}) => {
  const [status, setStatus] = useState<'ready' | 'authenticating' | 'forwarding'>('ready');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const accessTokenInputRef = useRef<HTMLInputElement | null>(null);
  const idTokenInputRef = useRef<HTMLInputElement | null>(null);
  const errorInputRef = useRef<HTMLInputElement | null>(null);

  const callbackAction = `http://127.0.0.1:${port}/auth-callback`;

  const submitToDesktopApp = (payload: {
    accessToken?: string;
    idToken?: string;
    error?: string;
  }) => {
    setStatus('forwarding');
    if (accessTokenInputRef.current) {
      accessTokenInputRef.current.value = payload.accessToken ?? '';
    }
    if (idTokenInputRef.current) {
      idTokenInputRef.current.value = payload.idToken ?? '';
    }
    if (errorInputRef.current) {
      errorInputRef.current.value = payload.error ?? '';
    }
    formRef.current?.submit();
  };

  const handleContinueWithGoogle = async () => {
    setErrorMessage(null);
    setStatus('authenticating');
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      const accessToken = cred?.accessToken ?? '';
      const idToken = cred?.idToken ?? '';

      if (!accessToken && !idToken) {
        setStatus('ready');
        setErrorMessage('Google სესიის ტოკენის მიღება ვერ მოხერხდა. სცადეთ თავიდან.');
        return;
      }

      submitToDesktopApp({ accessToken, idToken });
    } catch (err) {
      setStatus('ready');
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMessage('Google-ის ფანჯარა დაიხურა. დააჭირეთ გაგრძელებას ხელახლა.');
        return;
      }
      setErrorMessage(
        err instanceof Error ? err.message : 'Google ავტორიზაცია ვერ შესრულდა.',
      );
    }
  };

  const handleCancel = () => {
    submitToDesktopApp({ error: 'canceled' });
  };

  return (
    <div className="min-h-dvh w-full bg-[#1B241E] text-[#F2E9D8] flex items-center justify-center p-6">
      <main className="w-full max-w-md bg-[#24201B] border border-[#DAC8A8]/20 rounded-lg p-7 space-y-5">
        <div className="space-y-1.5">
          <div className="text-xs font-semibold tracking-wide text-[#C89B3C]">
            ფეოდალები · Windows აპლიკაცია
          </div>
          <h1
            className="font-display text-2xl font-bold text-[#F2E9D8] leading-snug"
            style={{ textWrap: 'balance' }}
          >
            ავტორიზაცია სისტემური ბრაუზერიდან
          </h1>
          <p className="text-sm text-[#B8AA92] leading-relaxed">
            გაიარეთ Google ანგარიშით შესვლა უსაფრთხოდ ბრაუზერში. დასრულებისთანავე
            ავტომატურად დაბრუნდებით Windows აპლიკაციაში.
          </p>
        </div>

        {errorMessage && (
          <div className="p-3 rounded bg-[#4A1C24]/70 border border-[#9E2A2B] text-xs text-[#F2E9D8]">
            {errorMessage}
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={status !== 'ready'}
            onClick={() => void handleContinueWithGoogle()}
            className="w-full min-h-[46px] py-3 px-5 rounded bg-[#9E2A2B] hover:bg-[#B43435] disabled:opacity-60 text-[#F2E9D8] font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {status === 'forwarding' ? (
              <>
                <ExternalLink className="w-4 h-4 shrink-0" />
                <span>დაბრუნება Windows აპლიკაციაში...</span>
              </>
            ) : status === 'authenticating' ? (
              <>
                <LogIn className="w-4 h-4 shrink-0" />
                <span>Google ფანჯრის მოლოდინი...</span>
              </>
            ) : (
              <>
                <LogIn className="w-4 h-4 shrink-0" />
                <span>Google ანგარიშით გაგრძელება</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={status === 'forwarding'}
            onClick={handleCancel}
            className="w-full min-h-[40px] py-2 px-4 rounded text-xs text-[#B8AA92] hover:text-[#F2E9D8] hover:bg-[#2E2923] flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <X className="w-3.5 h-3.5 shrink-0" />
            <span>გაუქმება</span>
          </button>
        </div>

        {/* Hidden top-level POST form avoids Chrome Mixed-Content / Private Network Access fetch blocks */}
        <form
          ref={formRef}
          method="POST"
          action={callbackAction}
          className="hidden"
        >
          <input type="hidden" name="state" value={state} />
          <input ref={accessTokenInputRef} type="hidden" name="accessToken" defaultValue="" />
          <input ref={idTokenInputRef} type="hidden" name="idToken" defaultValue="" />
          <input ref={errorInputRef} type="hidden" name="error" defaultValue="" />
        </form>
      </main>
    </div>
  );
};
