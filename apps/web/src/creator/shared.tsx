import { artistHref } from '../listener/music';

/** Ссылка на профиль артиста в таблицах дашборда и статистики. */
export function ArtistHrefLink({ artist }: { artist: string }) {
  return (
    <a className="creator-artist-link" href={artistHref(artist)}>
      {artist}
    </a>
  );
}
