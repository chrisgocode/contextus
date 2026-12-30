import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

// What a Guess row and a request's row both show beside the word.

export type Player = { name: string; image?: string | null };

export function HintTag() {
  return (
    <span className="rounded bg-black/30 px-1.5 py-0.5 text-xs">hint</span>
  );
}

export function PlayerAvatar({
  player,
  className = "h-5 w-5",
}: {
  player: Player;
  className?: string;
}) {
  return (
    <Avatar className={`${className} ring-1 ring-black/30`}>
      {player.image && <AvatarImage src={player.image} alt={player.name} />}
      <AvatarFallback className="text-[10px]">
        {player.name.slice(0, 1).toUpperCase()}
      </AvatarFallback>
    </Avatar>
  );
}
