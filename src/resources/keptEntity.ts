import { Entity } from '@data-client/rest';

/**
 * What the app also keeps on the device, such as the games of an account. Its
 * read is answered once and for good, so the store has to hold on to it for as
 * long: it drops an entity some minutes after nothing shows it, going by the
 * endpoint that wrote it last, and the read would then answer with nothing and
 * never ask the device again.
 */
export abstract class KeptEntity extends Entity {
  static mergeMetaWithStore(
    ...[before, now, existing, incoming]: Parameters<typeof Entity.mergeMetaWithStore>
  ) {
    const meta = super.mergeMetaWithStore(before, now, existing, incoming);
    return { ...meta, expiresAt: Infinity };
  }
}
