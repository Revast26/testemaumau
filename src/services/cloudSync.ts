import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import type {
  HeroBannerSlide,
  Piece,
  PieceVersion,
  PublicFormConfig,
  TeamMember,
  WorkspaceSettings,
} from '../types';
import { compressDataUrlToLimit } from '../utils/image';
import { sanitizeExternalUrl } from '../utils/workflow';
import {
  DEFAULT_APPEARANCE_SETTINGS,
  sanitizeAppearance,
} from '../utils/appearance';
import {
  OperationType,
  db,
  handleFirestoreError,
  testFirestoreConnection,
} from './firebaseClient';

export const DEFAULT_WORKSPACE_ID = 'default';
export const BOOTSTRAPPED_ADMIN_EMAIL = 'mauriciopdas@gmail.com';

export interface MemberCredentialBackup {
  passwordHash?: string;
  mustChangePassword?: boolean;
  recoveryCodeHash?: string;
  recoveryCodeExpiresAt?: string;
}

export interface CloudWorkspaceSnapshot {
  nextNumber: number;
  settings: WorkspaceSettings;
  pieces: Piece[];
  credentials: Record<string, MemberCredentialBackup>;
}

const createdAtCache = new Map<string, unknown>();

function sanitizeFirestoreId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_');
  return (cleaned || 'item').slice(0, 120);
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      // Preserve Firestore Timestamp / FieldValue sentinel instances untouched
      return value;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

function ensureValidHexColor(color: string | undefined, fallback: string): string {
  if (color && /^#[0-9a-fA-F]{3,8}$/.test(color.trim())) {
    return color.trim();
  }
  return fallback;
}

function isFirestoreTimestamp(val: unknown): boolean {
  return Boolean(
    val &&
      typeof val === 'object' &&
      typeof (val as { toMillis?: unknown }).toMillis === 'function'
  );
}

async function resolveCloudCreatedAt(
  docPath: string,
  docRef: ReturnType<typeof doc>
): Promise<unknown> {
  const cached = createdAtCache.get(docPath);
  if (isFirestoreTimestamp(cached)) {
    return cached;
  }
  createdAtCache.delete(docPath);
  try {
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const existingCreatedAt = snap.data()?.cloudCreatedAt;
      if (isFirestoreTimestamp(existingCreatedAt)) {
        createdAtCache.set(docPath, existingCreatedAt);
        return existingCreatedAt;
      }
    }
  } catch {
    // If doc doesn't exist yet or isn't readable before create, treat as new create
  }
  return serverTimestamp();
}

async function upsertDocWithTimestamps(
  docPath: string,
  buildPayload: (cloudCreatedAt: unknown) => Record<string, unknown>
): Promise<void> {
  const ref = doc(db, docPath);
  const createdAt = await resolveCloudCreatedAt(docPath, ref);
  const payload = stripUndefined({
    ...buildPayload(createdAt),
    cloudCreatedAt: createdAt,
    cloudUpdatedAt: serverTimestamp(),
  });
  try {
    await setDoc(ref, payload);
    // Refresh cache with actual server timestamp if newly created
    if (!createdAtCache.has(docPath)) {
      const fresh = await getDoc(ref).catch(() => null);
      if (fresh?.exists() && fresh.data()?.cloudCreatedAt) {
        createdAtCache.set(docPath, fresh.data().cloudCreatedAt);
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function fetchCloudPublicFormConfig(): Promise<PublicFormConfig | null> {
  await testFirestoreConnection();
  const path = 'publicConfig/form';
  try {
    const snap = await getDoc(doc(db, 'publicConfig', 'form'));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      companyName: String(data.companyName || ''),
      brandWordmark: String(data.brandWordmark || ''),
      internalSectorName: String(data.internalSectorName || ''),
      designTeamName: String(data.designTeamName || ''),
      websiteUrl: typeof data.websiteUrl === 'string' ? data.websiteUrl : undefined,
      brandPrimaryColor: String(data.brandPrimaryColor || '#008c50'),
      brandAccentColor: String(data.brandAccentColor || '#95fd3f'),
      logoDataUrl: typeof data.logoDataUrl === 'string' ? data.logoDataUrl : undefined,
      formTitle: String(data.formTitle || ''),
      formDescription: String(data.formDescription || ''),
      formBannerImageUrl:
        typeof data.formBannerImageUrl === 'string' ? data.formBannerImageUrl : undefined,
      formBannerTitle:
        typeof data.formBannerTitle === 'string' ? data.formBannerTitle : undefined,
      formBannerMessage:
        typeof data.formBannerMessage === 'string' ? data.formBannerMessage : undefined,
      serviceSlas: (data.serviceSlas as PublicFormConfig['serviceSlas']) || [],
      clientDepartments: (data.clientDepartments as string[]) || [],
      channels: (data.channels as string[]) || [],
      allowUrgentRequests: data.allowUrgentRequests !== false,
      corporateEmailDomains: (data.corporateEmailDomains as string[]) || [],
      defaultExternalApproverIds: (data.defaultExternalApproverIds as string[]) || [],
      approvers: (data.approvers as PublicFormConfig['approvers']) || [],
      appearance: sanitizeAppearance(
        data.appearance as WorkspaceSettings['appearance'],
        DEFAULT_APPEARANCE_SETTINGS
      ),
    };
  } catch (error) {
    // Public config might not exist yet before first admin cloud sync
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('permission') || msg.includes('insufficient')) {
      return null;
    }
    return null;
  }
}

export async function loadCloudWorkspaceSnapshot(params: {
  includePrivateVault: boolean;
}): Promise<CloudWorkspaceSnapshot | null> {
  await testFirestoreConnection();

  const workspacePath = `workspaces/${DEFAULT_WORKSPACE_ID}`;
  let wsSnap;
  try {
    wsSnap = await getDoc(doc(db, 'workspaces', DEFAULT_WORKSPACE_ID));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, workspacePath);
  }

  if (!wsSnap.exists()) {
    return null;
  }

  const wsData = wsSnap.data() as Record<string, unknown>;
  if (isFirestoreTimestamp(wsData.cloudCreatedAt)) {
    createdAtCache.set(workspacePath, wsData.cloudCreatedAt);
  }
  // If an unmigrated legacy nested workspace document exists without top-level members, treat cloud settings as uninitialized until admin re-syncs
  if (!Array.isArray(wsData.members)) {
    return null;
  }

  // Load workspace assets (logo, formBanner, heroBanners, member avatars)
  const assetsPath = `workspaces/${DEFAULT_WORKSPACE_ID}/assets`;
  let assetsSnap;
  try {
    assetsSnap = await getDocs(collection(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'assets'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, assetsPath);
  }

  let logoDataUrl: string | undefined;
  let formBannerImageUrl: string | undefined;
  const heroAssets = new Map<string, { dataUrl: string; title?: string; sortOrder: number }>();
  const avatarAssets = new Map<string, string>();

  assetsSnap.forEach((docSnap) => {
    const a = docSnap.data() as Record<string, unknown>;
    if (a.cloudCreatedAt) {
      createdAtCache.set(`${assetsPath}/${docSnap.id}`, a.cloudCreatedAt);
    }
    const kind = String(a.kind || '');
    const dataUrl = typeof a.dataUrl === 'string' ? a.dataUrl : '';
    if (!dataUrl) return;
    if (kind === 'logo') {
      logoDataUrl = dataUrl;
    } else if (kind === 'form_banner') {
      formBannerImageUrl = dataUrl;
    } else if (kind === 'hero_banner') {
      const refId = String(a.refId || docSnap.id);
      heroAssets.set(refId, {
        dataUrl,
        title: typeof a.title === 'string' ? a.title : undefined,
        sortOrder: Number(a.sortOrder ?? 0),
      });
    } else if (kind === 'avatar') {
      const refId = String(a.refId || docSnap.id.replace(/^avatar_/, ''));
      avatarAssets.set(refId, dataUrl);
    }
  });

  const heroMeta = Array.isArray(wsData.heroBannerMeta)
    ? (wsData.heroBannerMeta as Array<{ id: string; title?: string }>)
    : [];
  const heroBanners: HeroBannerSlide[] = [];
  if (heroMeta.length > 0) {
    for (const meta of heroMeta) {
      const found = heroAssets.get(meta.id);
      if (found) {
        heroBanners.push({
          id: meta.id,
          title: meta.title || found.title,
          imageDataUrl: found.dataUrl,
        });
      }
    }
  } else if (heroAssets.size > 0) {
    const ordered = Array.from(heroAssets.entries()).sort(
      (a, b) => a[1].sortOrder - b[1].sortOrder
    );
    for (const [id, info] of ordered) {
      heroBanners.push({ id, title: info.title, imageDataUrl: info.dataUrl });
    }
  }

  const rawMembers = Array.isArray(wsData.members)
    ? (wsData.members as TeamMember[])
    : [];
  const members: TeamMember[] = rawMembers.map((m) => ({
    ...m,
    avatarUrl: avatarAssets.get(m.id) ?? m.avatarUrl,
  }));

  const settings: WorkspaceSettings = {
    companyName: String(wsData.companyName || 'Minha Empresa'),
    brandWordmark: String(wsData.brandWordmark || 'Comunicação'),
    panelTitle: String(wsData.panelTitle || 'Painel de Aprovação'),
    websiteUrl: typeof wsData.websiteUrl === 'string' ? wsData.websiteUrl : undefined,
    internalSectorName: String(wsData.internalSectorName || 'Marketing'),
    designTeamName: String(wsData.designTeamName || 'Design'),
    agencyName: String(wsData.agencyName || 'Agência Parceira'),
    agencyShortName: String(wsData.agencyShortName || 'Agência'),
    brandPrimaryColor: String(wsData.brandPrimaryColor || '#EA1D2C'),
    brandAccentColor: String(wsData.brandAccentColor || '#FFB800'),
    logoDataUrl,
    heroBanners: heroBanners.length > 0 ? heroBanners : undefined,
    heroBannerIntervalSec: Number(wsData.heroBannerIntervalSec ?? 6),
    members,
    serviceSlas: (wsData.serviceSlas as WorkspaceSettings['serviceSlas']) || [],
    warningDaysThreshold: Number(wsData.warningDaysThreshold ?? 2),
    clientDepartments: (wsData.clientDepartments as string[]) || [],
    channels: (wsData.channels as string[]) || [],
    statusLabels: (wsData.statusLabels as WorkspaceSettings['statusLabels']) || {},
    formTitle: String(wsData.formTitle || ''),
    formDescription: String(wsData.formDescription || ''),
    formBannerImageUrl,
    formBannerTitle:
      typeof wsData.formBannerTitle === 'string' ? wsData.formBannerTitle : undefined,
    formBannerMessage:
      typeof wsData.formBannerMessage === 'string' ? wsData.formBannerMessage : undefined,
    defaultExternalApproverIds: (wsData.defaultExternalApproverIds as string[]) || [],
    allowUrgentRequests: wsData.allowUrgentRequests !== false,
    agencyAccessEnabled: wsData.agencyAccessEnabled !== false,
    corporateEmailDomains: (wsData.corporateEmailDomains as string[]) || [],
    gmailAutomation: wsData.gmailAutomation as WorkspaceSettings['gmailAutomation'],
    appearance: sanitizeAppearance(
      wsData.appearance as WorkspaceSettings['appearance'],
      DEFAULT_APPEARANCE_SETTINGS
    ),
    settingsUpdatedAt:
      typeof wsData.settingsUpdatedAt === 'string' ? wsData.settingsUpdatedAt : undefined,
    configRevision: Number(wsData.configRevision ?? 0),
  };

  // Load pieceAssets (version preview images)
  const pieceAssetsPath = `workspaces/${DEFAULT_WORKSPACE_ID}/pieceAssets`;
  let pieceAssetsSnap;
  try {
    pieceAssetsSnap = await getDocs(
      collection(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'pieceAssets')
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, pieceAssetsPath);
  }

  const pieceImageMap = new Map<string, string>();
  pieceAssetsSnap.forEach((docSnap) => {
    const pa = docSnap.data() as Record<string, unknown>;
    if (pa.cloudCreatedAt) {
      createdAtCache.set(`${pieceAssetsPath}/${docSnap.id}`, pa.cloudCreatedAt);
    }
    const pieceId = String(pa.pieceId || '');
    const version = Number(pa.version || 0);
    const dataUrl = typeof pa.dataUrl === 'string' ? pa.dataUrl : '';
    if (pieceId && version && dataUrl) {
      pieceImageMap.set(`${pieceId}:v${version}`, dataUrl);
    }
  });

  // Load pieces
  const piecesPath = `workspaces/${DEFAULT_WORKSPACE_ID}/pieces`;
  let piecesSnap;
  try {
    piecesSnap = await getDocs(collection(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'pieces'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, piecesPath);
  }

  const pieces: Piece[] = [];
  piecesSnap.forEach((docSnap) => {
    const raw = docSnap.data() as Record<string, unknown>;
    if (raw.cloudCreatedAt) {
      createdAtCache.set(`${piecesPath}/${docSnap.id}`, raw.cloudCreatedAt);
    }
    const rawVersions = Array.isArray(raw.versions) ? (raw.versions as PieceVersion[]) : [];
    const hydratedVersions: PieceVersion[] = rawVersions.map((v) => ({
      ...v,
      previewImage:
        pieceImageMap.get(`${String(raw.id)}:v${v.version}`) ?? v.previewImage,
    }));

    pieces.push({
      id: String(raw.id),
      number: Number(raw.number),
      protocol: String(raw.protocol),
      title: String(raw.title),
      format: String(raw.format),
      channel: String(raw.channel),
      dimensions: typeof raw.dimensions === 'string' ? raw.dimensions : undefined,
      origin: (raw.origin as Piece['origin']) || 'marketing',
      requesterId: String(raw.requesterId),
      requesterName: String(raw.requesterName),
      requesterEmail:
        typeof raw.requesterEmail === 'string' ? raw.requesterEmail : undefined,
      clientDepartment:
        typeof raw.clientDepartment === 'string' ? raw.clientDepartment : undefined,
      assignedDesignId:
        typeof raw.assignedDesignId === 'string' ? raw.assignedDesignId : undefined,
      assignedDesignName:
        typeof raw.assignedDesignName === 'string' ? raw.assignedDesignName : undefined,
      assignmentReason:
        typeof raw.assignmentReason === 'string' ? raw.assignmentReason : undefined,
      isUrgent: Boolean(raw.isUrgent),
      urgencyReason:
        typeof raw.urgencyReason === 'string' ? raw.urgencyReason : undefined,
      status: raw.status as Piece['status'],
      currentVersion: Number(raw.currentVersion || 1),
      dueDate: String(raw.dueDate),
      createdAt: String(raw.createdAt),
      updatedAt: String(raw.updatedAt),
      briefing: String(raw.briefing),
      copyText: typeof raw.copyText === 'string' ? raw.copyText : undefined,
      approvalChain: (raw.approvalChain as Piece['approvalChain']) || [],
      currentApproverIndex: Number(raw.currentApproverIndex || 0),
      requiresAgencyApproval: Boolean(raw.requiresAgencyApproval),
      agencyStatus: raw.agencyStatus as Piece['agencyStatus'],
      versions: hydratedVersions,
      history: (raw.history as Piece['history']) || [],
      emailLogs: (raw.emailLogs as Piece['emailLogs']) || undefined,
      designSyncedAt: String(raw.designSyncedAt || raw.updatedAt),
    });
  });

  pieces.sort((a, b) => b.number - a.number);

  // Load credentials vault if admin
  let credentials: Record<string, MemberCredentialBackup> = {};
  if (params.includePrivateVault) {
    const vaultPath = `workspaces/${DEFAULT_WORKSPACE_ID}/private/credentials`;
    try {
      const vaultSnap = await getDoc(
        doc(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'private', 'credentials')
      );
      if (vaultSnap.exists()) {
        const vd = vaultSnap.data() as Record<string, unknown>;
        if (vd.cloudCreatedAt) {
          createdAtCache.set(vaultPath, vd.cloudCreatedAt);
        }
        if (vd.credentials && typeof vd.credentials === 'object') {
          credentials = vd.credentials as Record<string, MemberCredentialBackup>;
        }
      }
    } catch {
      // Non-admin callers skip private vault safely
    }
  }

  return {
    nextNumber: Number(wsData.nextNumber || 1),
    settings,
    pieces,
    credentials,
  };
}

async function prepareAssetDataUrl(
  raw: string,
  maxWidth: number,
  maxHeight: number,
  maxChars: number
): Promise<string> {
  if (!raw.startsWith('data:image/')) {
    return raw.slice(0, maxChars);
  }
  if (raw.length <= maxChars) {
    return raw;
  }
  return compressDataUrlToLimit(raw, {
    maxWidth,
    maxHeight,
    quality: 0.8,
    maxChars,
  });
}

export async function saveCloudWorkspaceSnapshot(params: {
  actorEmail: string;
  isAdmin: boolean;
  snapshot: CloudWorkspaceSnapshot;
  syncSettingsAndAssets: boolean;
  syncPieces: boolean;
}): Promise<void> {
  await testFirestoreConnection();

  const cleanActor = params.actorEmail.trim().toLowerCase();
  const { settings, pieces, nextNumber, credentials } = params.snapshot;

  const existingWorkspaceRef = doc(db, 'workspaces', DEFAULT_WORKSPACE_ID);
  let ownerEmail = cleanActor || BOOTSTRAPPED_ADMIN_EMAIL;
  try {
    const existingWs = await getDoc(existingWorkspaceRef);
    const existingData = existingWs.exists() ? existingWs.data() : undefined;
    const existingOwner = existingData?.ownerEmail;
    if (typeof existingOwner === 'string' && existingOwner.trim().length >= 3) {
      ownerEmail = existingOwner.trim();
      if (isFirestoreTimestamp(existingData?.cloudCreatedAt)) {
        createdAtCache.set(
          `workspaces/${DEFAULT_WORKSPACE_ID}`,
          existingData?.cloudCreatedAt
        );
      }
    } else if (cleanActor.length >= 3) {
      ownerEmail = cleanActor;
    }
  } catch {
    if (cleanActor.length >= 3) ownerEmail = cleanActor;
  }

  const adminEmailSet = new Set<string>([ownerEmail, BOOTSTRAPPED_ADMIN_EMAIL]);
  const teamEmailSet = new Set<string>([ownerEmail, BOOTSTRAPPED_ADMIN_EMAIL]);
  for (const m of settings.members) {
    const ge = m.googleEmail?.trim().toLowerCase();
    if (ge) {
      teamEmailSet.add(ge);
      if (m.isAdmin) adminEmailSet.add(ge);
    }
  }
  const adminEmails = Array.from(adminEmailSet).slice(0, 10);
  const teamEmails = Array.from(teamEmailSet).slice(0, 50);

  if (params.syncSettingsAndAssets && params.isAdmin) {
    const cleanMembers = settings.members.slice(0, 50).map((m) => ({
      id: m.id,
      name: m.name,
      shortName: m.shortName,
      role: m.role,
      roleLabel: m.roleLabel,
      sector: m.sector,
      avatarInitial: m.avatarInitial,
      accentColor: ensureValidHexColor(m.accentColor, '#4F46E5'),
      isAdmin: Boolean(m.isAdmin),
      username: m.username,
      googleEmail: m.googleEmail?.trim().toLowerCase() || undefined,
      loginEnabled: m.loginEnabled !== false,
      hasPassword: Boolean(m.hasPassword),
      mustChangePassword: Boolean(m.mustChangePassword),
      hasRecoveryCode: Boolean(m.hasRecoveryCode),
    }));

    const heroBannerMeta = (settings.heroBanners || []).slice(0, 12).map((b) => ({
      id: sanitizeFirestoreId(b.id),
      title: b.title?.trim() || undefined,
    }));

    const rawSafeWebsite = sanitizeExternalUrl(settings.websiteUrl);
    const safeWebsite = rawSafeWebsite ? rawSafeWebsite.slice(0, 500) : undefined;

    await upsertDocWithTimestamps(`workspaces/${DEFAULT_WORKSPACE_ID}`, () => ({
      id: DEFAULT_WORKSPACE_ID,
      ownerEmail,
      adminEmails,
      teamEmails,
      nextNumber: Math.max(1, nextNumber),
      configRevision: Math.max(0, Number(settings.configRevision || 0)),
      settingsUpdatedAt: settings.settingsUpdatedAt || new Date().toISOString(),
      companyName: (settings.companyName?.trim() || 'Minha Empresa').slice(0, 140),
      brandWordmark: (settings.brandWordmark?.trim() || 'Comunicação').slice(0, 80),
      panelTitle: (settings.panelTitle?.trim() || 'Painel de Aprovação').slice(0, 180),
      websiteUrl: safeWebsite,
      internalSectorName: (settings.internalSectorName?.trim() || 'Marketing').slice(0, 100),
      designTeamName: (settings.designTeamName?.trim() || 'Design').slice(0, 100),
      agencyName: (settings.agencyName?.trim() || 'Agência Parceira').slice(0, 120),
      agencyShortName: (settings.agencyShortName?.trim() || 'Agência').slice(0, 80),
      brandPrimaryColor: ensureValidHexColor(settings.brandPrimaryColor, '#008c50'),
      brandAccentColor: ensureValidHexColor(settings.brandAccentColor, '#95fd3f'),
      heroBannerIntervalSec: Math.max(
        3,
        Math.min(60, Number(settings.heroBannerIntervalSec ?? 6))
      ),
      warningDaysThreshold: Math.max(
        0,
        Math.min(60, Number(settings.warningDaysThreshold ?? 2))
      ),
      formTitle: (settings.formTitle?.trim() || 'Solicitação de Peça').slice(0, 200),
      formDescription: (settings.formDescription || '').slice(0, 1500),
      formBannerTitle: settings.formBannerTitle?.trim().slice(0, 200) || undefined,
      formBannerMessage: settings.formBannerMessage?.trim().slice(0, 2000) || undefined,
      allowUrgentRequests: settings.allowUrgentRequests !== false,
      agencyAccessEnabled: settings.agencyAccessEnabled !== false,
      members: cleanMembers,
      serviceSlas: (settings.serviceSlas || []).slice(0, 40),
      clientDepartments: (settings.clientDepartments || []).slice(0, 60),
      channels: (settings.channels || []).slice(0, 60),
      statusLabels: settings.statusLabels || {},
      defaultExternalApproverIds: (settings.defaultExternalApproverIds || []).slice(0, 20),
      corporateEmailDomains: (settings.corporateEmailDomains || []).slice(0, 30),
      gmailAutomation: settings.gmailAutomation || {},
      appearance: sanitizeAppearance(settings.appearance, DEFAULT_APPEARANCE_SETTINGS),
      heroBannerMeta,
    }));

    // Sync Private Credentials Vault
    await upsertDocWithTimestamps(
      `workspaces/${DEFAULT_WORKSPACE_ID}/private/credentials`,
      () => ({
        id: 'credentials',
        workspaceOwnerEmail: ownerEmail,
        credentials: credentials || {},
      })
    );

    // Sync Assets (logo, form_banner, hero_banners, avatars) & prune removed ones
    const desiredAssets = new Map<
      string,
      {
        id: string;
        kind: 'logo' | 'form_banner' | 'hero_banner' | 'avatar';
        refId?: string;
        title?: string;
        sortOrder?: number;
        dataUrl: string;
      }
    >();

    let compactLogoForPublic: string | undefined;
    if (settings.logoDataUrl?.trim()) {
      const preparedLogo = await prepareAssetDataUrl(
        settings.logoDataUrl.trim(),
        600,
        300,
        240_000
      );
      compactLogoForPublic = preparedLogo;
      desiredAssets.set('logo', {
        id: 'logo',
        kind: 'logo',
        dataUrl: preparedLogo,
      });
    }

    let compactFormBannerForPublic: string | undefined;
    if (settings.formBannerImageUrl?.trim()) {
      const preparedBanner = await prepareAssetDataUrl(
        settings.formBannerImageUrl.trim(),
        1400,
        750,
        580_000
      );
      compactFormBannerForPublic = preparedBanner;
      desiredAssets.set('form_banner', {
        id: 'form_banner',
        kind: 'form_banner',
        dataUrl: preparedBanner,
      });
    }

    for (let i = 0; i < (settings.heroBanners || []).slice(0, 12).length; i++) {
      const slide = settings.heroBanners![i];
      if (!slide.imageDataUrl?.trim()) continue;
      const cleanSlideId = sanitizeFirestoreId(slide.id);
      const assetId = sanitizeFirestoreId(`hero_${cleanSlideId}`);
      const preparedHero = await prepareAssetDataUrl(
        slide.imageDataUrl.trim(),
        1600,
        900,
        650_000
      );
      desiredAssets.set(assetId, {
        id: assetId,
        kind: 'hero_banner',
        refId: cleanSlideId,
        title: slide.title?.trim().slice(0, 200) || undefined,
        sortOrder: i,
        dataUrl: preparedHero,
      });
    }

    for (const m of settings.members.slice(0, 50)) {
      if (!m.avatarUrl?.trim()) continue;
      const cleanMemberId = sanitizeFirestoreId(m.id);
      const assetId = sanitizeFirestoreId(`avatar_${cleanMemberId}`);
      const preparedAvatar = await prepareAssetDataUrl(
        m.avatarUrl.trim(),
        400,
        400,
        220_000
      );
      desiredAssets.set(assetId, {
        id: assetId,
        kind: 'avatar',
        refId: m.id,
        dataUrl: preparedAvatar,
      });
    }

    const existingAssetsSnap = await getDocs(
      collection(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'assets')
    ).catch(() => null);
    if (existingAssetsSnap) {
      for (const existingDoc of existingAssetsSnap.docs) {
        if (!desiredAssets.has(existingDoc.id)) {
          await deleteDoc(
            doc(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'assets', existingDoc.id)
          ).catch(() => {});
          createdAtCache.delete(
            `workspaces/${DEFAULT_WORKSPACE_ID}/assets/${existingDoc.id}`
          );
        }
      }
    }

    for (const [assetId, asset] of desiredAssets.entries()) {
      await upsertDocWithTimestamps(
        `workspaces/${DEFAULT_WORKSPACE_ID}/assets/${assetId}`,
        () => ({
          ...asset,
          workspaceOwnerEmail: ownerEmail,
          allowedEmails: teamEmails,
        })
      );
    }

    // Sync non-PII Public Form Config (/publicConfig/form)
    const publicApprovers = settings.members
      .filter((m) => m.role === 'aprovador')
      .slice(0, 30)
      .map((m) => ({
        id: m.id,
        shortName: m.shortName,
        role: m.role,
        avatarInitial: m.avatarInitial,
        accentColor: ensureValidHexColor(m.accentColor, '#059669'),
      }));

    await upsertDocWithTimestamps('publicConfig/form', () => ({
      id: 'form',
      ownerEmail,
      companyName: (settings.companyName || 'Minha Empresa').slice(0, 140),
      brandWordmark: (settings.brandWordmark || 'Comunicação').slice(0, 80),
      internalSectorName: (settings.internalSectorName || 'Marketing').slice(0, 100),
      designTeamName: (settings.designTeamName || 'Design').slice(0, 100),
      websiteUrl: safeWebsite,
      brandPrimaryColor: ensureValidHexColor(settings.brandPrimaryColor, '#008c50'),
      brandAccentColor: ensureValidHexColor(settings.brandAccentColor, '#95fd3f'),
      logoDataUrl: compactLogoForPublic,
      formTitle: (settings.formTitle || 'Solicitação de Peça').slice(0, 200),
      formDescription: (settings.formDescription || '').slice(0, 1500),
      formBannerImageUrl: compactFormBannerForPublic,
      formBannerTitle: settings.formBannerTitle?.trim().slice(0, 200) || undefined,
      formBannerMessage: settings.formBannerMessage?.trim().slice(0, 2000) || undefined,
      serviceSlas: (settings.serviceSlas || []).slice(0, 40),
      clientDepartments: (settings.clientDepartments || []).slice(0, 60),
      channels: (settings.channels || []).slice(0, 60),
      allowUrgentRequests: settings.allowUrgentRequests !== false,
      corporateEmailDomains: (settings.corporateEmailDomains || []).slice(0, 30),
      defaultExternalApproverIds: (settings.defaultExternalApproverIds || []).slice(0, 20),
      approvers: publicApprovers,
      appearance: sanitizeAppearance(settings.appearance, DEFAULT_APPEARANCE_SETTINGS),
    }));
  }

  if (params.syncPieces) {
    const desiredPieceIds = new Set<string>();
    const desiredPieceAssetIds = new Set<string>();

    for (const piece of pieces) {
      const cleanPieceId = sanitizeFirestoreId(piece.id);
      desiredPieceIds.add(cleanPieceId);

      const compactVersions: PieceVersion[] = [];
      for (const v of (piece.versions || []).slice(-30)) {
        const preview = v.previewImage?.trim();
        if (preview && preview.startsWith('data:image/')) {
          const assetId = sanitizeFirestoreId(`${cleanPieceId}_v${v.version}`);
          desiredPieceAssetIds.add(assetId);
          const preparedPreview = await prepareAssetDataUrl(
            preview,
            1400,
            1400,
            650_000
          );
          await upsertDocWithTimestamps(
            `workspaces/${DEFAULT_WORKSPACE_ID}/pieceAssets/${assetId}`,
            () => ({
              id: assetId,
              pieceId: cleanPieceId,
              version: v.version,
              dataUrl: preparedPreview,
              workspaceOwnerEmail: ownerEmail,
              allowedEmails: teamEmails,
            })
          );
          compactVersions.push({
            ...v,
            previewImage: undefined,
          });
        } else {
          compactVersions.push(v);
        }
      }

      await upsertDocWithTimestamps(
        `workspaces/${DEFAULT_WORKSPACE_ID}/pieces/${cleanPieceId}`,
        () => ({
          id: cleanPieceId,
          number: piece.number,
          protocol: piece.protocol.slice(0, 64),
          title: piece.title.slice(0, 300),
          format: piece.format.slice(0, 120),
          channel: piece.channel.slice(0, 120),
          dimensions: piece.dimensions?.trim().slice(0, 120) || undefined,
          origin: piece.origin,
          requesterId: piece.requesterId.slice(0, 128),
          requesterName: piece.requesterName.slice(0, 140),
          requesterEmail: piece.requesterEmail?.trim().slice(0, 160) || undefined,
          clientDepartment: piece.clientDepartment?.trim().slice(0, 140) || undefined,
          assignedDesignId: piece.assignedDesignId?.trim().slice(0, 128) || undefined,
          assignedDesignName: piece.assignedDesignName?.trim().slice(0, 140) || undefined,
          assignmentReason: piece.assignmentReason?.trim().slice(0, 500) || undefined,
          isUrgent: Boolean(piece.isUrgent),
          urgencyReason: piece.urgencyReason?.trim().slice(0, 500) || undefined,
          status: piece.status,
          currentVersion: Math.max(1, Number(piece.currentVersion || 1)),
          dueDate: piece.dueDate,
          createdAt: piece.createdAt,
          updatedAt: piece.updatedAt,
          briefing: piece.briefing.slice(0, 8000),
          copyText: piece.copyText?.trim().slice(0, 8000) || undefined,
          approvalChain: (piece.approvalChain || []).slice(0, 20),
          currentApproverIndex: Math.max(0, Number(piece.currentApproverIndex || 0)),
          requiresAgencyApproval: Boolean(piece.requiresAgencyApproval),
          agencyStatus: piece.agencyStatus || undefined,
          versions: compactVersions,
          history: (piece.history || []).slice(-250),
          emailLogs: piece.emailLogs ? piece.emailLogs.slice(-20) : undefined,
          designSyncedAt: piece.designSyncedAt || piece.updatedAt,
          workspaceOwnerEmail: ownerEmail,
          allowedEmails: teamEmails,
        })
      );
    }

    if (params.isAdmin) {
      const existingPiecesSnap = await getDocs(
        collection(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'pieces')
      ).catch(() => null);
      if (existingPiecesSnap) {
        for (const pDoc of existingPiecesSnap.docs) {
          if (!desiredPieceIds.has(pDoc.id)) {
            await deleteDoc(
              doc(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'pieces', pDoc.id)
            ).catch(() => {});
            createdAtCache.delete(
              `workspaces/${DEFAULT_WORKSPACE_ID}/pieces/${pDoc.id}`
            );
          }
        }
      }

      const existingPieceAssetsSnap = await getDocs(
        collection(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'pieceAssets')
      ).catch(() => null);
      if (existingPieceAssetsSnap) {
        for (const paDoc of existingPieceAssetsSnap.docs) {
          if (!desiredPieceAssetIds.has(paDoc.id)) {
            await deleteDoc(
              doc(db, 'workspaces', DEFAULT_WORKSPACE_ID, 'pieceAssets', paDoc.id)
            ).catch(() => {});
            createdAtCache.delete(
              `workspaces/${DEFAULT_WORKSPACE_ID}/pieceAssets/${paDoc.id}`
            );
          }
        }
      }
    }
  }
}
