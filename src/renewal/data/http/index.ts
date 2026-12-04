import type { DataSource } from '../ports';
import { createHttpClient, type HttpClientOptions } from './client';
import { createAccountAdapter, createSessionAdapter } from './sessionAdapter';
import {
  createCardAdapter,
  createInviteAdapter,
  createWorkspaceAdapter,
  createWorkspaceAdminAdapter,
} from './cardAndWorkspaceAdapter';
import { createDashboardAdapter, createTeamBuildingAdapter } from './teamBuildingAdapter';
import { createNotificationAdapter, createReportAdapter } from './opsAdapter';
import { createAnnouncementAdapter, createTeamSpaceAdapter } from './teamSpaceAdapter';
import { createChatAdapter, createVideoAdapter } from './communicationAdapter';

export const createHttpDataSource = (options?: HttpClientOptions): DataSource => {
  const http = createHttpClient(options);

  const session = createSessionAdapter(http);
  const cards = createCardAdapter(http);
  const workspaces = createWorkspaceAdapter(http);
  const workspaceAdmin = createWorkspaceAdminAdapter(http);
  const invites = createInviteAdapter(http);
  const teamBuilding = createTeamBuildingAdapter(http);
  const dashboard = createDashboardAdapter(http);
  const reports = createReportAdapter(http);
  const notifications = createNotificationAdapter(http);
  const announcements = createAnnouncementAdapter(http);
  const account = createAccountAdapter(http, { session, cards, workspaces, notifications });
  const teamSpace = createTeamSpaceAdapter(http, { session, workspaces });
  const chat = createChatAdapter(http, { session });
  const video = createVideoAdapter(http, { session });

  return {
    kind: 'http',
    session,
    workspaces,
    workspaceAdmin,
    account,
    reports,
    cards,
    teamBuilding,
    dashboard,
    invites,
    teamSpace,
    chat,
    video,
    notifications,
    announcements,
  };
};

export const httpDataSource: DataSource = createHttpDataSource();

export { createHttpClient, normalizeBaseUrl, mapStatusToErrorCode } from './client';
export type { HttpClient, HttpClientOptions, TokenStorage } from './client';
