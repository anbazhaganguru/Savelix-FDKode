import { useEffect, useRef, useImperativeHandle, forwardRef, useState, useCallback } from 'react';
import { ShieldCheck, AlertCircle, Loader2 } from 'lucide-react';

/**
 * Cloudflare Turnstile CAPTCHA Widget Component.
 * 
 * Supports submit-triggered on-demand verification, explicit rendering with
 * event-driven onload initialization (zero polling), warm-iframe imperative reset(),
 * full teardown remove(), promise-based verify(), and local dev simulation.
 */
export const TurnstileWidget = forwardRef(function TurnstileWidget(
  { onSuccess, onError, onExpire, theme = 'light', action = 'public_lead', className = '' },
  ref
) {
  const containerRef = useRef(null);
  const widgetIdRef = useRef(null);
  const pendingPromiseRef = useRef(null);
  const [isRequested, setIsRequested] = useState(false);
  const [renderTrigger, setRenderTrigger] = useState(0);
  const [status, setStatus] = useState('idle'); // 'idle' | 'verifying' | 'success' | 'error'
  const [errorMessage, setErrorMessage] = useState('');
  const [devVerified, setDevVerified] = useState(false);

  // Support both documented variable names for Cloudflare Turnstile Site Key
  const siteKey = (
    import.meta.env.VITE_TURNSTILE_SITE_KEY ||
    import.meta.env.VITE_CF_TURNSTILE_SITE_KEY ||
    ''
  ).trim();

  const isDev = import.meta.env.DEV;

  /**
   * Complete widget teardown.
   * Destroys Cloudflare widget instance, nullifies ID, unmounts container, and cancels promises.
   * Used for: successful submission, component unmount, or modal dismissal.
   */
  const handleRemove = useCallback(() => {
    if (pendingPromiseRef.current) {
      pendingPromiseRef.current.reject(new Error('Security challenge was dismissed.'));
      pendingPromiseRef.current = null;
    }
    if (widgetIdRef.current && typeof window !== 'undefined' && window.turnstile) {
      try {
        window.turnstile.remove(widgetIdRef.current);
      } catch {
        // ignore removal error if already unmounted
      }
      widgetIdRef.current = null;
    }
    setIsRequested(false);
    setStatus('idle');
    setErrorMessage('');
    setDevVerified(false);
  }, []);

  /**
   * Warm-iframe widget reset.
   * Clears existing token and resets Cloudflare challenge state without tearing down the iframe.
   * Used for: retryable API failures where the existing widget remains valid.
   */
  const handleReset = useCallback(() => {
    if (pendingPromiseRef.current) {
      pendingPromiseRef.current.reject(new Error('Security challenge was reset.'));
      pendingPromiseRef.current = null;
    }
    setDevVerified(false);
    setErrorMessage('');
    setStatus('idle');

    // Use turnstile.reset(widgetId) for existing widget instances to preserve warm iframe
    if (widgetIdRef.current && typeof window !== 'undefined' && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // Fallback: If reset throws (e.g. iframe disturbed), remove and re-initialize
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
        widgetIdRef.current = null;
        setIsRequested(false);
      }
    }
  }, []);

  /**
   * Imperative verification request.
   * Returns a Promise resolving to a fresh Turnstile token.
   */
  const handleVerify = useCallback(() => {
    return new Promise((resolve, reject) => {
      // Case 1: No site key configured
      if (!siteKey) {
        if (isDev) {
          setIsRequested(true);
          setStatus('verifying');
          pendingPromiseRef.current = { resolve, reject };
          return;
        }
        const err = new Error('Security challenge is currently unavailable. Please contact the clinic directly.');
        setStatus('error');
        setErrorMessage(err.message);
        reject(err);
        return;
      }

      // Case 2: Site key configured -> trigger verification
      if (pendingPromiseRef.current) {
        pendingPromiseRef.current.reject(new Error('Superceded by fresh verification attempt.'));
      }

      pendingPromiseRef.current = { resolve, reject };
      setIsRequested(true);
      setStatus('verifying');
      setErrorMessage('');

      // If widget already exists in DOM, reset it to re-execute challenge inside warm iframe
      if (widgetIdRef.current && typeof window !== 'undefined' && window.turnstile) {
        try {
          window.turnstile.reset(widgetIdRef.current);
        } catch {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {
            // ignore
          }
          widgetIdRef.current = null;
          setRenderTrigger((prev) => prev + 1);
        }
      } else {
        setRenderTrigger((prev) => prev + 1);
      }
    });
  }, [siteKey, isDev]);

  useImperativeHandle(ref, () => ({
    verify: handleVerify,
    reset: handleReset,
    remove: handleRemove,
    isRequested: () => isRequested
  }), [handleVerify, handleReset, handleRemove, isRequested]);

  useEffect(() => {
    if (!isRequested || !siteKey) {
      return;
    }

    let isCancelled = false;
    let cleanupListener = null;

    const renderWidget = () => {
      if (isCancelled || !containerRef.current) return;
      if (widgetIdRef.current) return; // Already rendered

      if (typeof window !== 'undefined' && window.turnstile && typeof window.turnstile.render === 'function') {
        try {
          const id = window.turnstile.render(containerRef.current, {
            sitekey: siteKey,
            theme: theme,
            action: action,
            retry: 'never',
            'refresh-expired': 'manual',
            'response-field': false,
            callback: (token) => {
              if (isCancelled) return;
              setStatus('success');
              if (pendingPromiseRef.current) {
                pendingPromiseRef.current.resolve(token);
                pendingPromiseRef.current = null;
              }
              if (onSuccess) onSuccess(token);
            },
            'error-callback': (code) => {
              if (isCancelled) return;
              setStatus('error');
              const msg = 'Security challenge verification failed. Please try again.';
              setErrorMessage(msg);
              if (pendingPromiseRef.current) {
                pendingPromiseRef.current.reject(new Error(msg));
                pendingPromiseRef.current = null;
              }
              if (onError) onError(code);
            },
            'expired-callback': () => {
              if (isCancelled) return;
              setStatus('error');
              const msg = 'Security challenge expired. Please verify again.';
              setErrorMessage(msg);
              if (pendingPromiseRef.current) {
                pendingPromiseRef.current.reject(new Error(msg));
                pendingPromiseRef.current = null;
              }
              if (onExpire) onExpire();
            },
            'timeout-callback': () => {
              if (isCancelled) return;
              setStatus('error');
              const msg = 'Security challenge timed out. Please try again.';
              setErrorMessage(msg);
              if (pendingPromiseRef.current) {
                pendingPromiseRef.current.reject(new Error(msg));
                pendingPromiseRef.current = null;
              }
              if (onError) onError('timeout');
            }
          });
          widgetIdRef.current = id;
        } catch {
          if (!isCancelled && pendingPromiseRef.current) {
            const msg = 'Unable to render security challenge. Please try again.';
            setStatus('error');
            setErrorMessage(msg);
            pendingPromiseRef.current.reject(new Error(msg));
            pendingPromiseRef.current = null;
          }
        }
      }
    };

    const isTurnstileReady = () => {
      return typeof window !== 'undefined' && Boolean(window.turnstile && typeof window.turnstile.render === 'function');
    };

    // Event-driven onload initialization: zero polling loop
    if (isTurnstileReady()) {
      renderWidget();
    } else {
      let timeoutId = null;

      const handleLoaded = () => {
        if (isTurnstileReady()) {
          if (cleanupListener) cleanupListener();
          renderWidget();
        }
      };

      cleanupListener = () => {
        if (typeof window !== 'undefined') {
          window.removeEventListener('turnstile:loaded', handleLoaded);
        }
        if (timeoutId) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }
      };

      if (typeof window !== 'undefined') {
        window.addEventListener('turnstile:loaded', handleLoaded);
      }

      timeoutId = setTimeout(() => {
        if (cleanupListener) cleanupListener();
        if (!isCancelled && !widgetIdRef.current) {
          const msg = 'Security service failed to load. Please check your internet connection or ad blocker and try again.';
          setStatus('error');
          setErrorMessage(msg);
          if (pendingPromiseRef.current) {
            pendingPromiseRef.current.reject(new Error(msg));
            pendingPromiseRef.current = null;
          }
        }
      }, 10000);

      // Race-safety check in case onTurnstileLoaded triggered right before listener attachment
      if (isTurnstileReady()) {
        if (cleanupListener) cleanupListener();
        renderWidget();
      }
    }

    return () => {
      isCancelled = true;
      if (cleanupListener) cleanupListener();
    };
  }, [isRequested, renderTrigger, siteKey, theme, action, onSuccess, onError, onExpire]);

  // Cleanup on component unmount
  useEffect(() => {
    return () => {
      if (pendingPromiseRef.current) {
        pendingPromiseRef.current.reject(new Error('Widget unmounted'));
        pendingPromiseRef.current = null;
      }
      if (widgetIdRef.current && typeof window !== 'undefined' && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
        widgetIdRef.current = null;
      }
    };
  }, []);

  // Do not render anything until verification is requested
  if (!isRequested) {
    return null;
  }

  // Case 1: Site key configured -> render Cloudflare Turnstile container
  if (siteKey) {
    return (
      <div className={`turnstile-container flex flex-col items-center justify-center my-3 animate-fadeIn ${className}`}>
        <div ref={containerRef} className="min-h-[65px] flex items-center justify-center" />
        {status === 'verifying' && (
          <div className="flex items-center gap-2 mt-1.5 text-xs text-savelix-grey">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-savelix-purple" />
            <span>Verifying security challenge...</span>
          </div>
        )}
        {status === 'error' && (
          <div className="flex items-center gap-2 mt-1.5 text-xs text-rose-600">
            <AlertCircle className="w-3.5 h-3.5 text-rose-500 flex-shrink-0" />
            <span>{errorMessage || 'Verification failed.'}</span>
          </div>
        )}
      </div>
    );
  }

  // Case 2: Development environment without configured site key -> Show Dev Mode Widget
  if (isDev) {
    return (
      <div className={`p-3 my-2 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs flex items-center justify-between gap-3 animate-fadeIn ${className}`}>
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-amber-600 flex-shrink-0" />
          <span>
            <strong>Turnstile (Dev Mode):</strong> Site key unset.
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            setDevVerified(true);
            setStatus('success');
            if (pendingPromiseRef.current) {
              pendingPromiseRef.current.resolve('dev_simulated_turnstile_token');
              pendingPromiseRef.current = null;
            }
            if (onSuccess) onSuccess('dev_simulated_turnstile_token');
          }}
          className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
            devVerified
              ? 'bg-emerald-600 text-white'
              : 'bg-amber-600 hover:bg-amber-700 text-white cursor-pointer'
          }`}
        >
          {devVerified ? '✓ Verified (Dev)' : 'Simulate Challenge'}
        </button>
      </div>
    );
  }

  // Case 3: Production without site key -> Show warning
  return (
    <div className={`p-3 my-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs flex items-center gap-2 animate-fadeIn ${className}`}>
      <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
      <span>Security challenge is currently unavailable. Please contact the clinic directly.</span>
    </div>
  );
});
