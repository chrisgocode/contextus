import type { Metadata } from "next";
import {
  GuideLink,
  GuidePage,
  GuideSection,
} from "@/app/_components/GuidePage";
import { guideMetadata } from "@/lib/site";

export const metadata: Metadata = guideMetadata({
  path: "/games-like-contexto",
  title: "Games Like Contexto: 5 Word Games About Meaning",
  description:
    "Five games like Contexto where meaning matters more than spelling, how each one differs, and which to pick for playing alone or with friends.",
});

export default function GamesLikeContexto() {
  return (
    <GuidePage
      path="/games-like-contexto"
      title="Games like Contexto: 5 word games about meaning"
    >
      <p>
        Contexto asks you to find a hidden word by meaning and ranks every guess
        by how close it is. These five games use the same kind of thinking. The
        first one is ours; the rest are made by other people.
      </p>
      <GuideSection title="1. Contextus: Contexto with other people">
        <p>
          Contextus uses the Contexto puzzles, but a whole room works on one
          guess list in real time. Pick it when you like Contexto as it is and
          want company. It is free, runs in the browser, and guests don&apos;t
          need an account. See{" "}
          <GuideLink href="/how-to-play">how a game works</GuideLink>.
        </p>
      </GuideSection>
      <GuideSection title="2. Semantle: a score instead of a rank">
        <p>
          <GuideLink href="https://semantle.com">Semantle</GuideLink> also hides
          a word and judges guesses by meaning, but it gives you a similarity
          score and only tells you how near you are once you reach the closest
          thousand words. That makes the opening harder. Pick it when Contexto
          has become too easy.
        </p>
      </GuideSection>
      <GuideSection title="3. Pimantle: guesses on a map">
        <p>
          <GuideLink href="https://semantle.pimanrul.es">Pimantle</GuideLink> is
          a fan-made take on Semantle that plots your guesses on a map, so you
          can see clusters form around the answer. Pick it if a long list of
          numbers is hard to read.
        </p>
      </GuideSection>
      <GuideSection title="4. Linxicon: connect two words">
        <p>
          <GuideLink href="https://linxicon.com">Linxicon</GuideLink> shows you
          both ends and asks for the middle. You get two words and build a chain
          of related words between them. Pick it when you want to make
          connections instead of hunting for a secret.
        </p>
      </GuideSection>
      <GuideSection title="5. Codenames: meaning as a team contest">
        <p>
          In <GuideLink href="https://codenames.game">Codenames</GuideLink>, one
          player gives a one-word clue that ties several words on the board
          together, and their team guesses which ones. It needs at least four
          people, or two for the co-op Duet version. Pick it for a group that
          likes to compete.
        </p>
      </GuideSection>
      <GuideSection title="Which one should you play?">
        <ul className="flex list-disc flex-col gap-2 pl-5">
          <li>Alone, and you want a challenge: Semantle.</li>
          <li>Alone, and you think visually: Pimantle or Linxicon.</li>
          <li>With friends, on the same side: Contextus.</li>
          <li>With friends, on rival teams: Codenames.</li>
        </ul>
      </GuideSection>
      <p>
        Playing with others? Our guide to{" "}
        <GuideLink href="/word-games-with-friends">
          word games with friends
        </GuideLink>{" "}
        has ideas for couples, groups, and calls.
      </p>
    </GuidePage>
  );
}
