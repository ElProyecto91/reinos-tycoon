import { Invitation, Recover } from './Access';
import ChampionshipPage from './ChampionshipPage';
import NewChampionship from './NewChampionship';
import Podium from './Podium';
import Room from './Room';

export default function OnlinePages({ page, arg }: { page: string; arg: string }) {
  if (page === 'invitacion') return <Invitation code={arg} />;
  if (page === 'recuperar') return <Recover code={arg} />;
  if (page === 'campeonato') return <ChampionshipPage key={arg} id={arg} />;
  if (page === 'podio') return <Podium key={arg} id={arg} />;
  if (page === 'nuevo-campeonato') return <NewChampionship />;
  return <Room />;
}
