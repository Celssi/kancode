'use client';

import type { AppSettings, Project, Ticket } from '@shared/types';
import { ApiTokensDialog } from '@/components/ApiTokensDialog';
import { ConnectRepoDialog } from '@/components/ConnectRepoDialog';
import { ModelSettingsDialog } from '@/components/ModelSettingsDialog';
import { NewTicketDialog } from '@/components/NewTicketDialog';
import { ProjectSettingsDialog } from '@/components/ProjectSettingsDialog';
import { QueueDialog } from '@/components/QueueDialog';
import { HelpDialog } from '@/components/HelpDialog';
import { StatsDialog } from '@/components/StatsDialog';
import { TicketDrawer } from '@/components/TicketDrawer';

type DialogState = { open: boolean; key: number; hide: () => void };

export function HomePageDialogs({
  project,
  projectList,
  openTicket,
  appSettings,
  newTicket,
  connect,
  settings,
  stats,
  queue,
  tokens,
  models,
  help,
  selectProject,
  openTicketById,
}: {
  project: Project | null;
  projectList: Project[];
  openTicket: Ticket | null;
  appSettings: AppSettings;
  newTicket: {
    status: 'backlog' | 'todo' | null;
    key: number;
    hide: () => void;
  };
  connect: DialogState & { show: () => void };
  settings: DialogState & { show: () => void };
  stats: DialogState;
  queue: DialogState;
  tokens: DialogState;
  models: DialogState;
  help: DialogState;
  selectProject: (id: string) => void;
  openTicketById: (id: string | null) => void;
}) {
  const openTicketFromProject = (projectId: string, ticketId: string) => {
    selectProject(projectId);
    openTicketById(ticketId);
  };

  return (
    <>
      <TicketDrawer
        ticket={openTicket}
        project={project}
        projects={projectList}
        onOpenTicket={openTicketById}
        onClose={() => openTicketById(null)}
      />
      {project ? (
        <NewTicketDialog
          key={`new:${newTicket.key}:${project.id}`}
          project={project}
          projects={projectList}
          status={newTicket.status}
          onClose={newTicket.hide}
        />
      ) : null}
      <ConnectRepoDialog
        key={`connect:${connect.key}`}
        open={connect.open}
        connected={projectList.map(p => p.repoFullName)}
        onClose={connect.hide}
        onConnected={selectProject}
      />
      {stats.key > 0 ? (
        <StatsDialog
          key={`stats:${stats.key}`}
          open={stats.open}
          onClose={stats.hide}
          projects={projectList}
          settings={appSettings}
        />
      ) : null}
      {queue.open ? (
        <QueueDialog
          key={`queue:${queue.key}`}
          open={queue.open}
          onClose={queue.hide}
          projects={projectList}
          budgetReached={Boolean(appSettings.budgetReached)}
          onOpenTicket={openTicketFromProject}
        />
      ) : null}
      {tokens.open ? (
        <ApiTokensDialog
          key={`tokens:${tokens.key}`}
          open={tokens.open}
          onClose={tokens.hide}
        />
      ) : null}
      {models.open ? (
        <ModelSettingsDialog
          key={`models:${models.key}`}
          open={models.open}
          onClose={models.hide}
          settings={appSettings}
        />
      ) : null}
      <HelpDialog
        key={`help:${help.key}`}
        open={help.open}
        onClose={help.hide}
      />
      <ProjectSettingsDialog
        key={`settings:${settings.key}:${project?.id}`}
        project={project}
        open={settings.open}
        onClose={settings.hide}
      />
    </>
  );
}
