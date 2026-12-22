import { useTranslation } from 'react-i18next';
import { copyText } from './MemberBulkBar';
import { Button, useToast } from './ui';

/**
 * The one-time reveal of a generated password. The clear text never comes back
 * from the server again, so this card is the only chance to copy or dictate it.
 */
export default function Credentials({ username, password, onClose, notice }) {
  const { t } = useTranslation();
  const toast = useToast();

  async function copyAll() {
    try {
      // With the old fallback: plain http or an old WebView has no Clipboard API
      await copyText(`${username}\n${password}`);
      toast.success(t('leader.accountCopied'));
    } catch {
      // A copy that failed, not a «loading» one: the fields above stay selectable by hand
      toast.error(t('member.bulkCopyFailed'));
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{notice || t('leader.accountPasswordOnce')}</p>
      <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-4" dir="ltr">
        {/* A username runs to 32 characters: it wraps inside the card on a phone
            rather than pushing past the dialog's edge */}
        <div className="flex items-baseline justify-between gap-3">
          <span className="shrink-0 text-xs text-muted-foreground">{t('auth.username')}</span>
          <span className="min-w-0 select-all break-all text-end font-medium">{username}</span>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <span className="shrink-0 text-xs text-muted-foreground">{t('auth.password')}</span>
          <span className="min-w-0 select-all break-all text-end font-mono text-lg font-semibold tracking-wide">
            {password}
          </span>
        </div>
      </div>
      {/* Stacked at every width, as on a phone: the card lives in a narrow dialog, where
          «Copier l'identifiant et le mot de passe» beside «Fermer» ran past its edge */}
      <div className="flex flex-col-reverse gap-2">
        <Button variant="outline" onClick={copyAll}>
          {t('leader.accountCopy')}
        </Button>
        <Button variant="brand" onClick={onClose}>
          {t('common.close')}
        </Button>
      </div>
    </div>
  );
}
