import { Stack, Text } from '@reactive/silk-native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { ExternalLink } from '@/components/ExternalLink';
import { Page } from '@/components/Page';
import { PageIntro, textColumn } from '@/components/PageIntro';
import { SOURCE_URL } from '@/components/SourceLink';
import { STAGE_MAX } from '@/components/Stage';

/** When the policy below last changed. */
const UPDATED = 'January 1, 2027';

const LICHESS_PRIVACY = 'https://lichess.org/privacy';

const CHESSCOM_PRIVACY = 'https://www.chess.com/legal/privacy';

const GITHUB_PRIVACY =
  'https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement';

/**
 * The privacy policy (/privacy), which Google Play's listing links to. Keep it
 * true to what the app does: a new network request or stored value may need a
 * line here and a change to the Data safety answers in `store/listing.md`.
 */
export function PrivacyPolicy() {
  return (
    <Page
      title="Privacy · Opening Night"
      header={{ place: { name: 'Privacy' }, back: { href: '/', label: 'Back to the board' } }}
      maxWidth={STAGE_MAX}
    >
      <View style={styles.content}>
        <PageIntro eyebrow={`Updated ${UPDATED}`} title="Privacy">
          Opening Night collects nothing about you. It has no accounts of its own, ads, analytics or
          tracking, and it sends nothing you do to anyone, except to lichess or chess.com when you
          import a game from them, practise against one of their players or look at your own games,
          and to lichess when you sign in with it.
        </PageIntro>
        <Section heading="What stays on your device">
          Your settings, your progress through the lessons, the opportunities you save, the players
          you add to practise against and your own games are saved on your device, in the app&apos;s
          own storage (or, on the web, the browser&apos;s). They never leave it. Uninstalling the
          app, or clearing the site&apos;s data in your browser, deletes them.
        </Section>
        <Section heading="Importing a game from lichess or chess.com">
          When you paste a game&apos;s link or type a player&apos;s name into Import, the app asks
          that game&apos;s site for it, or both sites for that player&apos;s recent games. chess.com
          finds a game only among its player&apos;s games, so for a chess.com link the app asks for
          the games of the player you name. The first name that finds a game, or the chess.com name
          you type on Import, is kept on your device as yours, so Import opens on your games;
          clearing that box deletes it. It sends each site only the game&apos;s id or the name you
          typed, without your account, and saves nothing they send back: a game stays in memory
          while the app is open, and a player&apos;s list for a few minutes. A game you paste in
          full (a PGN) is read on your device and sent nowhere. A game you share to the installed
          website from another app arrives in the page&apos;s address, so GitHub Pages, which hosts
          the website, receives it as part of that address. The sites handle these requests under
          their own policies: lichess&apos;s{' '}
          <ExternalLink url={LICHESS_PRIVACY}>privacy policy</ExternalLink> and chess.com&apos;s{' '}
          <ExternalLink url={CHESSCOM_PRIVACY}>privacy policy</ExternalLink>.
        </Section>
        <Section heading="Practising against a lichess or chess.com player">
          When you type a player&apos;s name to practise against them, the app looks for it on both
          sites, as Import does. When you go to add a player&apos;s account on the other site, it
          looks there for the name you know them by, before you type another. If you add the player,
          or play on from a review of a game you imported against them, it asks their site for their
          public games, and again for new ones each time you open the app while they are your
          opponent. It keeps, on your device only, the name until you remove the player, and each
          game&apos;s moves, opening, time format, date, result, link and both players&apos; ratings
          until then or until later opponents&apos; games need the room. Until you remove the player
          it also keeps there what it works out from those games: what the player would likely do in
          positions they haven&apos;t had. A set-up you save from their games keeps the names of the
          accounts it counted until you remove the set-up. It sends the site only their name and the
          dates to look between, without your account. A player you pick from those ready to
          download comes from this website instead, with their public games and the accounts those
          were played on: the app asks neither site for them, and keeps them on your device until
          you remove the player.
        </Section>
        <Section heading="What to look out for in your own games">
          When you open this page, the app asks lichess or chess.com for your own public games,
          under the name you signed in or import with, or one you pick there; a name you type there
          is looked up on both sites, as on Import. It sends a site only the name and the dates to
          look between, without your account. It keeps, on your device only, a name you pick there
          until you remove it, and your games, as it does another player&apos;s, until then or until
          other players&apos; games need the room. An account&apos;s games also go when you sign
          out, or clear your chess.com name on Import. While you are signed in, games of your
          lichess account that you remove there load again the next time you open the page. If you
          also practise against that name, or picked it there before it was your account, signing
          out or clearing it leaves the name and its games, and removing it only as your opponent
          leaves its games and what the app worked out from them; all go once you remove it
          everywhere you added it. What the engine on your device makes of the moves you repeat is
          saved there too, without a name, and stays when you remove the games, so that a move is
          rarely checked twice; the oldest goes once there is a lot of it, and all of it when your
          device&apos;s storage for the app is full.
        </Section>
        <Section heading="Signing in with lichess">
          You can sign in with your lichess account, so the opportunity finder counts real lichess
          games instead of estimating them, and lessons and game reviews show how often players make
          moves the guide doesn&apos;t count, and so you can pick who to practise against from the
          players you follow there. You sign in on lichess&apos;s own page; the app gets your
          lichess username and a token that lets it ask lichess&apos;s opening explorer and read,
          not change, who you follow, and keeps both on your device. On the website, starting a
          sign-in also keeps a one-time check code on your device, used only to finish that sign-in,
          until the next sign-in replaces it. While you are signed in, the app sends lichess, with
          that token, each position it asks about and, only when you look for a player to practise
          against, a request for who you follow. It keeps that list only while the app is open.
          Signing out deletes the token and your username as your account from your device, and asks
          lichess to revoke the token; what remains if you also use that name elsewhere in the app
          is under &quot;What to look out for in your own games&quot;. lichess handles these
          requests under its <ExternalLink url={LICHESS_PRIVACY}>privacy policy</ExternalLink>.
        </Section>
        <Section heading="What the app downloads">
          The engines and lessons run on your device. The Android app comes with them, except Full
          Stockfish, the strongest opponent: the first time you pick it, the app downloads it from
          this website, which GitHub Pages hosts, and keeps it. When you go to add a player to
          practise against, or play one you downloaded, it asks this website which players are ready
          to download, and downloads the one you pick. An app installed from GitHub rather than
          Google Play also asks GitHub for a newer version when it opens, and downloads what
          changed; it says nothing about you or your device. On the web, they load from this website
          like the rest of the page. Like any web server, GitHub may log the address your device
          connects from when it asks for a file; its{' '}
          <ExternalLink url={GITHUB_PRIVACY}>privacy statement</ExternalLink> says how it handles
          that.
        </Section>
        <Section heading="Links">
          Links to opening guides and to the source code open in your browser, under those
          sites&apos; own policies.
        </Section>
        <Section heading="Children">
          The app collects no information from anyone, including children under 13. Importing a
          game, practising against a player, looking at your own games and signing in with lichess,
          described above, are the only times it sends anything about you, and only to lichess or
          chess.com (and a game shared to the website, to its host).
        </Section>
        <Section heading="Questions">
          Ask on the app&apos;s{' '}
          <ExternalLink url={`${SOURCE_URL}/issues`}>GitHub issues</ExternalLink> page. If this
          policy changes, the new version will be on this page with a new date.
        </Section>
      </View>
    </Page>
  );
}

function Section({
  heading,
  children,
}: {
  readonly heading: string;
  readonly children: ReactNode;
}) {
  return (
    <Stack gap="2">
      <Text role="heading" accessibilityRole="header">
        {heading}
      </Text>
      <Text role="body">{children}</Text>
    </Stack>
  );
}

const styles = StyleSheet.create({
  // Narrower than the column: paragraphs of prose read best in shorter lines.
  content: { ...textColumn, maxWidth: 680, gap: 32 },
});
