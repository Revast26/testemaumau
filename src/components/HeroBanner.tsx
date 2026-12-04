import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Bell,
  Camera,
  ChevronLeft,
  ChevronRight,
  Globe,
  ImagePlus,
  Link2,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { getStatusLabel } from '../constants';
import { HeroBannerSlide, Piece, TeamMember, WorkspaceSettings } from '../types';
import { sanitizeExternalUrl } from '../utils/workflow';
import { MemberAvatar } from './MemberAvatar';

interface HeroBannerProps {
  activeUser: TeamMember;
  settings: WorkspaceSettings;
  pieces: Piece[];
  myPendingCount: number;
  onlyMyPending: boolean;
  canSeePanel: boolean;
  canCreateInternal: boolean;
  canSubmitAgency: boolean;
  canUseClientFormLink: boolean;
  isAdm: boolean;
  sseConnected?: boolean;
  onTogglePending: () => void;
  onOpenNewModal: (
    mode: 'request_design' | 'standalone_approval' | 'agency_submission'
  ) => void;
  onPreviewForm: () => void;
  onEditMyAvatar: () => void;
  onOpenBannerEditor: () => void;
  onSelectPiece: (piece: Piece) => void;
}

export function HeroBanner({
  activeUser,
  settings,
  pieces,
  myPendingCount,
  onlyMyPending,
  canSeePanel,
  canCreateInternal,
  canSubmitAgency,
  canUseClientFormLink,
  isAdm,
  sseConnected = false,
  onTogglePending,
  onOpenNewModal,
  onPreviewForm,
  onEditMyAvatar,
  onOpenBannerEditor,
  onSelectPiece,
}: HeroBannerProps) {
  const slides: HeroBannerSlide[] = settings.heroBanners || [];
  const intervalMs = Math.max(3, settings.heroBannerIntervalSec ?? 6) * 1000;
  const safeWebsiteUrl = sanitizeExternalUrl(settings.websiteUrl);

  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [failedSlides, setFailedSlides] = useState<Record<string, boolean>>({});

  const [protocolQuery, setProtocolQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notFoundMsg, setNotFoundMsg] = useState('');
  const searchBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeIndex >= slides.length && slides.length > 0) {
      setActiveIndex(0);
    }
  }, [slides.length, activeIndex]);

  useEffect(() => {
    if (slides.length <= 1 || paused) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % slides.length);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [slides.length, intervalMs, paused]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const normalizedQuery = protocolQuery.trim().replace(/^#/, '').toLowerCase();

  const protocolMatches = useMemo(() => {
    if (!normalizedQuery) return [];
    const exact: Piece[] = [];
    const starts: Piece[] = [];
    const partial: Piece[] = [];

    for (const p of pieces) {
      const numStr = String(p.number).toLowerCase();
      const protoStr = p.protocol.toLowerCase();
      if (numStr === normalizedQuery || protoStr === normalizedQuery) {
        exact.push(p);
      } else if (
        numStr.startsWith(normalizedQuery) ||
        protoStr.startsWith(normalizedQuery)
      ) {
        starts.push(p);
      } else if (
        protoStr.includes(normalizedQuery) ||
        numStr.includes(normalizedQuery)
      ) {
        partial.push(p);
      }
    }

    return [...exact, ...starts, ...partial];
  }, [pieces, normalizedQuery]);

  const handleOpenMatchedPiece = (piece: Piece) => {
    onSelectPiece(piece);
    setProtocolQuery('');
    setNotFoundMsg('');
    setSearchFocused(false);
  };

  const handleProtocolSearch = (e: FormEvent) => {
    e.preventDefault();
    if (!normalizedQuery) {
      setNotFoundMsg('Digite o número ou código do protocolo para buscar.');
      return;
    }

    const exact = protocolMatches.find(
      (p) =>
        String(p.number).toLowerCase() === normalizedQuery ||
        p.protocol.toLowerCase() === normalizedQuery
    );

    if (exact) {
      handleOpenMatchedPiece(exact);
      return;
    }

    if (protocolMatches.length === 1) {
      handleOpenMatchedPiece(protocolMatches[0]);
      return;
    }

    if (protocolMatches.length > 1) {
      setNotFoundMsg('');
      setSearchFocused(true);
      return;
    }

    setNotFoundMsg(`Protocolo "${protocolQuery.trim()}" não encontrado.`);
  };

  const currentSlide = slides[activeIndex];
  const hasVisibleImage =
    Boolean(currentSlide?.imageDataUrl) && !failedSlides[currentSlide.id];

  const fallbackGradient = {
    background: `linear-gradient(125deg, ${settings.brandPrimaryColor} 0%, #9F1239 52%, #1E1B4B 100%)`,
  };

  return (
    <section
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      style={fallbackGradient}
      className="relative rounded-3xl text-white shadow-md border border-black/5 min-h-[210px] sm:min-h-[228px] flex flex-col justify-between"
    >
      {/* Rotating Background Image Layer ONLY (Buttons & search stay 100% fixed above) */}
      <div
        className="absolute inset-0 rounded-3xl overflow-hidden pointer-events-none"
        aria-hidden="true"
      >
        <AnimatePresence mode="sync" initial={false}>
          {hasVisibleImage && currentSlide && (
            <motion.div
              key={currentSlide.id}
              initial={{ opacity: 0, scale: 1.03 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
              className="absolute inset-0"
            >
              <img
                src={currentSlide.imageDataUrl}
                alt={currentSlide.title || 'Banner do painel'}
                referrerPolicy="no-referrer"
                onError={() =>
                  setFailedSlides((prev) => ({ ...prev, [currentSlide.id]: true }))
                }
                className="w-full h-full object-cover object-center"
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Measured WCAG contrast scrim so white headline and fixed buttons are always sharp */}
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/65 to-slate-950/30" />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/55 via-transparent to-slate-950/20" />
      </div>

      {/* Top Row inside Banner: Slide caption / Website link / ADM Banner Edit Trigger */}
      <div className="relative z-10 px-5 sm:px-7 pt-4 flex items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-[11.5px] font-medium text-white/85">
          {sseConnected && (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[10.5px] font-bold">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              Ao vivo
            </span>
          )}
          <span>{settings.companyName}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate max-w-[220px]">
            {currentSlide?.title || settings.internalSectorName}
          </span>
          {safeWebsiteUrl && (
            <a
              href={safeWebsiteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 text-white text-[10.5px] font-semibold transition-colors"
            >
              <Globe className="w-3 h-3" />
              <span>Site oficial</span>
            </a>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {slides.length > 1 && (
            <div className="hidden sm:flex items-center gap-1 bg-black/30 backdrop-blur-sm rounded-full px-1.5 py-1 border border-white/15">
              <button
                type="button"
                onClick={() =>
                  setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length)
                }
                className="p-1 rounded-full text-white/80 hover:text-white hover:bg-white/15 transition-colors"
                aria-label="Banner anterior"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <div className="flex items-center gap-1.5 px-1">
                {slides.map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    aria-label={`Ir para banner ${idx + 1}`}
                    className={`h-1.5 rounded-full transition-all duration-200 ${
                      idx === activeIndex
                        ? 'w-5 bg-white'
                        : 'w-1.5 bg-white/45 hover:bg-white/75'
                    }`}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => setActiveIndex((prev) => (prev + 1) % slides.length)}
                className="p-1 rounded-full text-white/80 hover:text-white hover:bg-white/15 transition-colors"
                aria-label="Próximo banner"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {isAdm && (
            <button
              type="button"
              onClick={onOpenBannerEditor}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-semibold bg-white/15 hover:bg-white/25 text-white border border-white/25 backdrop-blur-sm transition-colors whitespace-nowrap"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Editar fundo ({slides.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Fixed Foreground Layer: User Avatar, Greeting & Action Buttons */}
      <div className="relative z-10 px-5 sm:px-7 pb-5 sm:pb-6 pt-3 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-3 max-w-3xl">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={onEditMyAvatar}
              title="Alterar minha foto de perfil"
              className="group relative rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-white shrink-0"
            >
              <MemberAvatar
                member={activeUser}
                size="lg"
                ringClassName="ring-2 ring-white/80 shadow-lg"
              />
              <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-slate-900/90 text-white border border-white/70 flex items-center justify-center group-hover:scale-110 transition-transform">
                <Camera className="w-3 h-3" />
              </span>
            </button>

            <div className="min-w-0">
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-balance leading-tight">
                Olá, {activeUser.shortName}!
              </h2>
              <p className="text-xs sm:text-sm text-white/85 mt-0.5">
                {myPendingCount > 0
                  ? `Você tem ${myPendingCount} ${
                      myPendingCount === 1 ? 'peça esperando' : 'peças esperando'
                    } por você no painel.`
                  : 'Tudo em dia! Nenhuma pendência na sua vez neste momento.'}
              </p>
            </div>
          </div>

          {/* Fixed Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {canSeePanel && (
              <button
                type="button"
                onClick={onTogglePending}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-transform duration-150 active:scale-[0.98] whitespace-nowrap shadow-sm ${
                  onlyMyPending
                    ? 'bg-slate-950 text-white ring-2 ring-white/40'
                    : 'bg-white text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Bell className="w-3.5 h-3.5 text-amber-500" />
                <span>{onlyMyPending ? 'Mostrando pendências' : 'Ver pendências'}</span>
                <span className="px-1.5 py-0.5 rounded-full bg-[#EA1D2C] text-white text-[10px] font-mono tabular-nums">
                  {myPendingCount}
                </span>
              </button>
            )}

            {canCreateInternal && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenNewModal('request_design')}
                  style={{ backgroundColor: settings.brandAccentColor }}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-extrabold text-slate-950 hover:brightness-95 transition-all duration-150 active:scale-[0.98] whitespace-nowrap shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Pedir peça à {settings.designTeamName}
                </button>

                <button
                  type="button"
                  onClick={() => onOpenNewModal('standalone_approval')}
                  style={{ backgroundColor: settings.brandAccentColor }}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-extrabold text-slate-950 hover:brightness-95 transition-all duration-150 active:scale-[0.98] whitespace-nowrap shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Enviar peça avulsa
                </button>
              </>
            )}

            {activeUser.role === 'agencia' && canSubmitAgency && (
              <button
                type="button"
                onClick={() => onOpenNewModal('agency_submission')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold bg-white text-slate-900 hover:bg-slate-50 transition-all duration-150 active:scale-[0.98] whitespace-nowrap shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                Enviar peça da {settings.agencyShortName}
              </button>
            )}

            {canUseClientFormLink && (
              <button
                type="button"
                onClick={onPreviewForm}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold bg-white/15 hover:bg-white/25 text-white border border-white/30 backdrop-blur-sm transition-colors whitespace-nowrap"
              >
                <Link2 className="w-3.5 h-3.5" />
                Formulário clientes internos
              </button>
            )}
          </div>
        </div>

        {/* Fixed Right Side: Direct Protocol Search Control */}
        <div
          ref={searchBoxRef}
          className="relative w-full lg:w-[360px] xl:w-[400px] shrink-0 space-y-2"
        >
          <form
            onSubmit={handleProtocolSearch}
            className="flex items-center gap-1.5 p-1.5 rounded-2xl bg-white/95 text-slate-900 shadow-lg border border-white/80 focus-within:ring-2 focus-within:ring-white/80"
          >
            <Search
              className="w-4 h-4 text-slate-400 ml-2 shrink-0"
              aria-hidden="true"
            />
            <input
              type="text"
              value={protocolQuery}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                setProtocolQuery(e.target.value);
                setNotFoundMsg('');
                setSearchFocused(true);
              }}
              placeholder="Buscar protocolo (ex: #12 ou MKT-...)"
              aria-label="Pesquisar protocolo pelo número"
              className="flex-1 min-w-0 bg-transparent text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none py-1.5"
            />
            {protocolQuery && (
              <button
                type="button"
                onClick={() => {
                  setProtocolQuery('');
                  setNotFoundMsg('');
                }}
                aria-label="Limpar busca de protocolo"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="submit"
              style={{ backgroundColor: settings.brandPrimaryColor }}
              className="px-3.5 py-2 rounded-xl text-xs font-bold text-white hover:opacity-95 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              Buscar protocolo
            </button>
          </form>

          {notFoundMsg && (
            <div className="px-3 py-2 rounded-xl bg-slate-950/85 backdrop-blur-sm border border-white/15 text-[11.5px] font-medium text-amber-200 flex items-center justify-between gap-2">
              <span>{notFoundMsg}</span>
              <button
                type="button"
                onClick={() => setNotFoundMsg('')}
                className="text-white/70 hover:text-white shrink-0"
                aria-label="Fechar aviso"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {searchFocused && normalizedQuery.length > 0 && !notFoundMsg && (
            <div className="absolute left-0 right-0 top-full mt-1.5 z-30 rounded-2xl bg-white text-slate-900 shadow-2xl border border-slate-200 overflow-hidden">
              {protocolMatches.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500">
                  Nenhum protocolo encontrado para &ldquo;{protocolQuery.trim()}&rdquo;.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                  <div className="px-3.5 py-2 bg-slate-50 text-[11px] font-semibold text-slate-500">
                    {protocolMatches.length === 1
                      ? '1 protocolo encontrado · clique para abrir'
                      : `${protocolMatches.length} protocolos encontrados · clique para abrir`}
                  </div>
                  {protocolMatches.slice(0, 6).map((piece) => (
                    <button
                      key={piece.id}
                      type="button"
                      onClick={() => handleOpenMatchedPiece(piece)}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
                          <span className="font-bold text-indigo-700">
                            #{piece.number}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="text-slate-600 truncate">
                            {piece.protocol}
                          </span>
                        </div>
                        <div className="text-xs font-bold text-slate-900 truncate mt-0.5">
                          {piece.title}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {piece.clientDepartment || piece.requesterName}
                        </div>
                      </div>
                      <span className="px-2 py-1 rounded-lg bg-slate-100 text-[11px] font-semibold text-slate-700 whitespace-nowrap shrink-0">
                        {getStatusLabel(piece.status, settings.statusLabels)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Mobile slide dots */}
          {slides.length > 1 && (
            <div className="flex sm:hidden items-center justify-end gap-1.5 pt-1">
              {slides.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-label={`Banner ${idx + 1}`}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === activeIndex ? 'w-5 bg-white' : 'w-1.5 bg-white/45'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
