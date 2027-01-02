import { Enter, Invitation } from './Access';
import Admin from './Admin';
import ChampionshipPage from './ChampionshipPage';
import LeaguePage from './LeaguePage';
import NewChampionship from './NewChampionship';
import NewLeague from './NewLeague';
import Podium from './Podium';
import Room from './Room';

export default function OnlinePages({ page, arg }: { page: string; arg: string }) {
  if (page === 'invitacion') return <Invitation code={arg} />;
  if (page === 'entrar') return <Enter code={arg} />;
  if (page === 'campeonato') return <ChampionshipPage key={arg} id={arg} />;
  if (page === 'podio') return <Podium key={arg} id={arg} />;
  if (page === 'liga') return <LeaguePage key={arg} id={arg} />;
  if (page === 'nueva-liga') return <NewLeague />;
  if (page === 'nuevo-campeonato') return <NewChampionship />;
  if (page === 'admin') return <Admin />;
  return <Room />;
}
