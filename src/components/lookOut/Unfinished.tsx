import { IconActions } from '@/components/IconActions';
import { Reason } from '@/components/sites/SiteAnswer';
import { NewVersionError } from '@/files/newVersion';
import { reload } from '@/files/reload';
import type { Failure } from '@/profile/failure';

/** That a list is not whole, `text`, with a press to try the rest again, or to reload where a newer build replaced the page's. */
export function Unfinished({
  text,
  failed,
}: {
  readonly text: string;
  readonly failed: readonly Failure[];
}) {
  const replaced = failed.find(({ error }) => error instanceof NewVersionError);
  return (
    <Reason text={replaced ? replaced.error.message : text}>
      <IconActions
        actions={[
          replaced
            ? { icon: 'refresh', tip: 'Reload', onPress: reload }
            : {
                icon: 'refresh',
                tip: 'Try again',
                onPress: () => failed.forEach(({ retry }) => void retry()),
              },
        ]}
      />
    </Reason>
  );
}
