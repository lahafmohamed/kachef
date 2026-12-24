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
      {/* Each one under its name, on the whole width: a username runs to 32 characters and
          wraps inside the card on a phone rather than pushing past the dialog's edge */}
      <dl className="space-y-3.5 rounded-xl bg-field p-4">
        <div>
          <dt className="text-[0.8125rem] text-muted-foreground">{t('auth.username')}</dt>
          <dd dir="ltr" className="mt-0.5 select-all break-all text-[1.0625rem] font-medium rtl:text-right">
            {username}
          </dd>
        </div>
        <div>
          <dt className="text-[0.8125rem] text-muted-foreground">{t('auth.password')}</dt>
          {/* Every letter told apart (l, I, 1): it is often read aloud or copied by hand */}
          <dd dir="ltr" className="mt-0.5 select-all break-all font-mono text-[1.375rem] font-semibold leading-snug rtl:text-right">
            {password}
          </dd>
        </div>
      </dl>
      {/* Stacked at every width, as on a phone: the card lives in a narrow dialog, where
          «Copier l'identifiant et le mot de passe» beside «Fermer» ran past its edge.
          Copying leads: closed without it, the password is lost */}
      <div className="flex flex-col gap-2">
        <Button onClick={copyAll}>{t('leader.accountCopy')}</Button>
        <Button variant="outline" onClick={onClose}>
          {t('common.close')}
        </Button>
      </div>
    </div>
  );
}
