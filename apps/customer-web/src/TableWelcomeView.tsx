import React, { useState, useEffect, useCallback } from 'react';
import { Button, ShopCard, Spinner, Badge, Icon } from '@restaurant-order/ui';
import type { QrResolveResponse, QrExchangeResponse } from '@restaurant-order/contracts';
import {
  customerQrApi,
  CustomerQrApiError,
  getCustomerSession,
  setCustomerSession,
  clearCustomerSession,
} from './customerQrApi';

export interface TableWelcomeViewProps {
  initialToken?: string;
  qrToken?: string;
  onSessionReady?: (session: QrExchangeResponse) => void;
}

type Language = 'tr' | 'en';

const TRANSLATIONS = {
  tr: {
    loading: 'Masa ve oturum bilgileri doğrulanıyor...',
    welcomeHeader: 'Masaya Hoş Geldiniz',
    continueToTable: 'Masaya Devam Et',
    exchanging: 'Oturum Başlatılıyor...',
    sessionActive: 'Masa Oturumu Açıldı',
    sessionNotice: 'Bu telefondan verdiğiniz siparişler doğrudan bu masaya gelir.',
    resolveHint: 'Doğru masada olduğunuzu kontrol edin ve devam edin. Siparişleriniz bu masaya gelir.',
    leave: 'Başka masaya geç',
    tableLabel: 'Masa',
    branchLabel: 'Şube',
    retry: 'Yeniden Dene',
    errors: {
      invalid: 'Geçersiz veya bozuk QR kodu. Lütfen masadaki QR kodunu tekrar okutun.',
      revoked: 'Bu QR kodunun sürümü yenilenmiş ve geçerliliğini yitirmiştir. Lütfen güncel masa QR kodunu tarayın.',
      session_closed: 'Bu masaya ait oturum sonlandırılmıştır.',
      inactive_table: 'Bu masa şu anda hizmete kapalıdır. Lütfen restoran personeline başvurun.',
      rate_limited: 'Çok fazla deneme yapıldı. Lütfen biraz bekleyin.',
      unavailable: 'Sistem geçici olarak hizmet veremiyor. Lütfen kısa süre sonra tekrar deneyin.',
      generic: 'Bağlantı sırasında bir hata oluştu. Lütfen tekrar deneyin.',
    },
  },
  en: {
    loading: 'Validating table and session credentials...',
    welcomeHeader: 'Welcome to Your Table',
    continueToTable: 'Continue to Table',
    exchanging: 'Starting Session...',
    sessionActive: 'Table Session Started',
    sessionNotice: 'Orders placed from this phone go straight to this table.',
    resolveHint: 'Check that this is your table, then continue. Your orders will be sent here.',
    leave: 'Switch table',
    tableLabel: 'Table',
    branchLabel: 'Branch',
    retry: 'Try Again',
    errors: {
      invalid: 'Invalid or corrupted QR code. Please scan the table QR code again.',
      revoked: 'This QR code has been rotated and is no longer valid. Please scan the updated table QR code.',
      session_closed: 'The dining session for this table has ended.',
      inactive_table: 'This table is currently inactive. Please speak to the restaurant staff.',
      rate_limited: 'Too many requests. Please wait a moment.',
      unavailable: 'The service is temporarily unavailable. Please try again shortly.',
      generic: 'An unexpected connection error occurred. Please try again.',
    },
  },
};

export const TableWelcomeView: React.FC<TableWelcomeViewProps> = ({
  initialToken,
  qrToken,
  onSessionReady,
}) => {
  const [lang, setLang] = useState<Language>('tr');
  const t = TRANSLATIONS[lang];

  // Extract raw token from props or window location (/q/:token or ?token= or #/q/:token)
  const extractToken = useCallback((): string => {
    const rawProp = qrToken || initialToken;
    if (rawProp) return rawProp;
    if (typeof window === 'undefined') return '';

    // Check query param ?token=...
    const urlParams = new URLSearchParams(window.location.search);
    const queryToken = urlParams.get('token');
    if (queryToken) return queryToken;

    // Check path /q/:token
    const pathMatch = window.location.pathname.match(/\/q\/([^/?#]+)/);
    if (pathMatch?.[1]) return decodeURIComponent(pathMatch[1]);

    // Check hash #/q/:token
    const hashMatch = window.location.hash.match(/#\/q\/([^/?#]+)/);
    if (hashMatch?.[1]) return decodeURIComponent(hashMatch[1]);

    return '';
  }, [initialToken, qrToken]);

  const [token, setToken] = useState<string>(extractToken);
  const [resolveData, setResolveData] = useState<QrResolveResponse | null>(null);
  const [activeSession, setActiveSession] = useState<QrExchangeResponse | null>(getCustomerSession);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isExchanging, setIsExchanging] = useState<boolean>(false);
  const [errorType, setErrorType] = useState<string | null>(null);
  const [customErrorMessage, setCustomErrorMessage] = useState<string | null>(null);

  // Strip token from browser URL address bar after exchange
  const sanitizeUrl = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      const cleanPath = window.location.pathname.replace(/\/q\/[^/?#]+/, '');
      const searchParams = new URLSearchParams(window.location.search);
      searchParams.delete('token');
      const qs = searchParams.toString();
      const newUrl = `${cleanPath || '/'}${qs ? `?${qs}` : ''}`;
      window.history.replaceState(null, '', newUrl);
    } catch {
      // Ignore if history API restricted
    }
  }, []);

  // Resolve QR token
  const handleResolve = useCallback(async (tokenToResolve: string) => {
    if (!tokenToResolve) {
      setIsLoading(false);
      setErrorType('invalid');
      setCustomErrorMessage(null);
      return;
    }

    setIsLoading(true);
    setErrorType(null);
    setCustomErrorMessage(null);

    try {
      const data = await customerQrApi.resolveQr(tokenToResolve);
      setResolveData(data);
    } catch (err: unknown) {
      if (err instanceof CustomerQrApiError) {
        setErrorType(err.errorType);
        setCustomErrorMessage(err.message);
      } else {
        setErrorType('generic');
        setCustomErrorMessage(null);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const raw = extractToken();
    setToken(raw);
    if (!activeSession) {
      handleResolve(raw);
    } else {
      setIsLoading(false);
    }
  }, [extractToken, activeSession, handleResolve]);

  // Exchange QR token for session
  const handleExchange = async () => {
    if (!token) return;
    setIsExchanging(true);
    setErrorType(null);
    setCustomErrorMessage(null);

    try {
      const session = await customerQrApi.exchangeQr(token);
      setCustomerSession(session);
      setActiveSession(session);
      // Clean raw QR token from URL immediately
      sanitizeUrl();
      onSessionReady?.(session);
    } catch (err: unknown) {
      if (err instanceof CustomerQrApiError) {
        setErrorType(err.errorType);
        setCustomErrorMessage(err.message);
      } else {
        setErrorType('generic');
        setCustomErrorMessage(null);
      }
    } finally {
      setIsExchanging(false);
    }
  };

  const handleLeaveSession = () => {
    clearCustomerSession();
    setActiveSession(null);
    setResolveData(null);
    const raw = extractToken();
    handleResolve(raw);
  };

  const displayedErrorMessage = customErrorMessage || (errorType ? (t.errors[errorType as keyof typeof t.errors] || t.errors.generic) : null);

  const errorTitle =
    errorType === 'invalid'
      ? (lang === 'tr' ? 'Geçersiz QR Kod' : 'Invalid QR Code')
      : errorType === 'revoked'
      ? (lang === 'tr' ? 'İptal Edilmiş QR' : 'Revoked QR Code')
      : errorType === 'inactive_table'
      ? (lang === 'tr' ? 'Masa Kapalı' : 'Inactive Table')
      : (lang === 'tr' ? 'Bir Sorun Oluştu' : 'An Error Occurred');

  return (
    <div className="cw-welcome" data-testid="table-welcome-container">
      <div className="cw-lang" role="group" aria-label={lang === 'tr' ? 'Dil' : 'Language'}>
        <button type="button" aria-pressed={lang === 'tr'} onClick={() => setLang('tr')} data-testid="lang-tr-btn">
          TR
        </button>
        <button type="button" aria-pressed={lang === 'en'} onClick={() => setLang('en')} data-testid="lang-en-btn">
          EN
        </button>
      </div>

      <ShopCard maxWidth={440}>
        {isLoading ? (
          <div className="cw-welcome__body" style={{ alignItems: 'center', padding: 'var(--ro-space-6) 0' }}>
            <Spinner size="lg" label={t.loading} />
            <p className="cw-muted">{t.loading}</p>
          </div>
        ) : errorType ? (
          <div className="cw-welcome__body" data-testid="qr-error-view">
            <span className="cw-state__icon" data-tone="danger" aria-hidden="true">
              <Icon name="alert" size={24} />
            </span>
            <h2 style={{ margin: 0, fontSize: 'var(--ro-font-size-3xl)' }}>{errorTitle}</h2>
            <p className="cw-muted" style={{ color: 'var(--ro-color-error-text)' }}>
              {displayedErrorMessage}
            </p>
            <Button
              variant="outline"
              size="lg"
              className="cw-block"
              onClick={() => handleResolve(token)}
              data-testid="qr-retry-btn"
            >
              {t.retry}
            </Button>
          </div>
        ) : activeSession ? (
          <div className="cw-welcome__body" data-testid="session-welcome-view">
            <div>
              <Badge variant="success">{t.sessionActive}</Badge>
            </div>
            <div>
              <h2 className="ro-figure cw-welcome__table">
                {t.tableLabel} {activeSession.tableNumber}
              </h2>
              <p className="cw-welcome__table-name">{activeSession.tableName}</p>
            </div>
            <hr className="cw-welcome__rule" />
            <p className="cw-muted">{t.sessionNotice}</p>
            <button
              type="button"
              className="cw-text-btn cw-text-btn--quiet"
              onClick={handleLeaveSession}
              data-testid="leave-session-btn"
            >
              {t.leave}
            </button>
          </div>
        ) : resolveData ? (
          <div className="cw-welcome__body" data-testid="table-resolve-view">
            <div>
              <p className="cw-welcome__branch">{resolveData.branchName}</p>
              <h2 className="ro-figure cw-welcome__table" style={{ marginTop: 'var(--ro-space-2)' }}>
                {t.tableLabel} {resolveData.tableNumber}
              </h2>
              <p className="cw-welcome__table-name">{resolveData.tableName}</p>
            </div>
            <hr className="cw-welcome__rule" />
            <p className="cw-muted">{t.resolveHint}</p>
            <Button
              variant="primary"
              size="lg"
              className="cw-block"
              onClick={handleExchange}
              disabled={isExchanging}
              data-testid="continue-to-table-btn"
              style={{ minHeight: '52px' }}
            >
              {isExchanging ? t.exchanging : t.continueToTable}
            </Button>
          </div>
        ) : null}
      </ShopCard>
    </div>
  );
};
