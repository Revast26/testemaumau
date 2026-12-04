import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  Cloud,
  Copy,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Link2,
  Lock,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { motion } from 'motion/react';
import type { AuthBootstrapStatus, TeamMember, WorkspaceSettings } from '../types';
import { getShareableOrigin, sanitizeExternalUrl } from '../utils/workflow';
import { ZaazLogo } from './ZaazLogo';

interface LoginViewProps {
  status: AuthBootstrapStatus;
  portalHint: 'agencia' | 'design' | null;
  formUrl: string;
  cloudSyncing?: boolean;
  onGoogleCloudLogin?: () => Promise<void>;
  onAuthenticated: (payload: {
    token: string;
    member: TeamMember;
    settings: WorkspaceSettings;
    mustChangePassword?: boolean;
  }) => void;
  onOpenClientForm: () => void;
}

type AuthMode = 'login' | 'reset';

export function LoginView({
  status,
  portalHint,
  formUrl,
  cloudSyncing = false,
  onGoogleCloudLogin,
  onAuthenticated,
  onOpenClientForm,
}: LoginViewProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState(
    status.bootstrapRequired
      ? status.suggestedAdminUsername || 'mauricio'
      : portalHint === 'agencia'
        ? 'agencia'
        : portalHint === 'design'
          ? 'design'
          : ''
  );
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedAppLink, setCopiedAppLink] = useState(false);
  const [allowAdminBootstrapFromPortal, setAllowAdminBootstrapFromPortal] =
    useState(false);

  const safeWebsiteUrl = sanitizeExternalUrl(status.websiteUrl);
  const appLink = getShareableOrigin();
  const heroBg = status.heroBanners?.[0]?.imageDataUrl;

  const handleCopyAppLink = async () => {
    if (!appLink) return;
    try {
      await navigator.clipboard.writeText(appLink);
      setCopiedAppLink(true);
      setTimeout(() => setCopiedAppLink(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleBootstrapSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (username.trim().length < 3) {
      setErrorMsg('Escolha um login com pelo menos 3 caracteres.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('A senha deve ter no mínimo 6 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('As senhas digitadas não coincidem.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/auth/bootstrap-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Não foi possível criar a senha inicial.');
      }
      onAuthenticated({
        token: data.token,
        member: data.member,
        settings: data.settings,
        mustChangePassword: false,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao configurar administrador.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!username.trim() || !password) {
      setErrorMsg('Digite seu login e senha para acessar o painel.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao fazer login.');
      }
      onAuthenticated({
        token: data.token,
        member: data.member,
        settings: data.settings,
        mustChangePassword: Boolean(data.mustChangePassword),
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro de autenticação.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!username.trim() || !recoveryCode.trim()) {
      setErrorMsg('Informe seu login e o código de recuperação enviado pelo ADM.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('A nova senha deve ter no mínimo 6 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('As novas senhas não coincidem.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/auth/reset-with-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          recoveryCode: recoveryCode.trim(),
          newPassword: password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Não foi possível redefinir a senha.');
      }
      onAuthenticated({
        token: data.token,
        member: data.member,
        settings: data.settings,
        mustChangePassword: false,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao redefinir senha.'
      );
    } finally {
      setBusy(false);
    }
  };

  const gradientStyle = {
    background: `linear-gradient(135deg, ${status.brandPrimaryColor} 0%, #0F172A 100%)`,
  };

  return (
    <div
      style={{ backgroundColor: 'var(--app-bg)', color: 'var(--body-color)' }}
      className="min-h-screen flex items-center justify-center p-4 sm:p-6 lg:p-10"
    >
      <div
        style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--card-border)' }}
        className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 rounded-3xl overflow-hidden shadow-xl border items-stretch"
      >
        {/* Left Creative Brand Showcase */}
        <div
          style={gradientStyle}
          className="lg:col-span-6 relative p-6 sm:p-8 flex flex-col justify-between text-white overflow-hidden min-h-[280px] lg:min-h-[600px]"
        >
          {heroBg && (
            <img
              src={heroBg}
              alt={status.companyName}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-35"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/55 to-slate-950/35" />

          <div className="relative z-10 space-y-5">
            <div className="inline-flex items-center gap-3 bg-white/95 text-slate-900 px-4 py-2 rounded-2xl shadow-sm">
              <ZaazLogo
                wordmark={status.brandWordmark}
                primaryColor={status.brandPrimaryColor}
                accentColor={status.brandAccentColor}
                logoDataUrl={status.logoDataUrl}
              />
            </div>

            <div className="space-y-2.5 pt-2">
              <p className="text-xs font-semibold text-white/80">
                {status.companyName} · Acesso Restrito ao Setor de {status.internalSectorName}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight text-balance">
                {status.panelTitle}
              </h1>
              <p className="text-xs sm:text-sm text-white/85 leading-relaxed max-w-md">
                Plataforma interna para aprovação sequencial, fila de criação criativa, validação com agência e acompanhamento em tempo real de cada protocolo.
              </p>
            </div>
          </div>

          {/* Playful iFood-style Workflow Journey Strip */}
          <div className="relative z-10 space-y-4 pt-6">
            <div className="rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 p-3.5">
              <p className="text-[11px] font-semibold text-white/80 mb-2.5">
                Fluxo ao vivo do setor
              </p>
              <div className="grid grid-cols-4 gap-2 text-center text-[11px] font-semibold">
                <div className="rounded-xl bg-white/10 py-2 px-1">
                  <span className="text-base block" aria-hidden="true">📥</span>
                  <span className="block mt-0.5 truncate">Pedidos</span>
                </div>
                <div className="rounded-xl bg-white/10 py-2 px-1">
                  <span className="text-base block" aria-hidden="true">🎨</span>
                  <span className="block mt-0.5 truncate">Design</span>
                </div>
                <div className="rounded-xl bg-white/10 py-2 px-1">
                  <span className="text-base block" aria-hidden="true">👀</span>
                  <span className="block mt-0.5 truncate">Aprovação</span>
                </div>
                <div className="rounded-xl bg-white/10 py-2 px-1">
                  <span className="text-base block" aria-hidden="true">🚀</span>
                  <span className="block mt-0.5 truncate">Entrega</span>
                </div>
              </div>
            </div>

            {/* Shareable App & Website Links */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {appLink && (
                <button
                  type="button"
                  onClick={handleCopyAppLink}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white font-semibold transition-colors whitespace-nowrap"
                >
                  {copiedAppLink ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-300" />
                      <span>Link do app copiado!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiar link do aplicativo</span>
                    </>
                  )}
                </button>
              )}

              {safeWebsiteUrl && (
                <a
                  href={safeWebsiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white font-semibold transition-colors whitespace-nowrap"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>Acessar site oficial</span>
                </a>
              )}
            </div>
          </div>
        </div>

        {/* Right Auth Panel */}
        <div className="lg:col-span-6 p-6 sm:p-8 lg:p-10 flex flex-col justify-between bg-white">
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-6"
          >
            {status.bootstrapRequired &&
            (portalHint === 'agencia' || portalHint === 'design') &&
            !allowAdminBootstrapFromPortal ? (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-700">
                    <Lock className="w-4 h-4" />
                    <span>
                      {portalHint === 'agencia'
                        ? 'Portal da Agência · Acesso pendente'
                        : 'Fila de Design · Acesso pendente'}
                    </span>
                  </div>
                  <h2 className="font-display text-2xl font-extrabold text-slate-900">
                    Aguardando liberação do administrador
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Para entrar neste portal com seu login individual (
                    <strong>{portalHint === 'agencia' ? 'agencia' : 'design'}</strong>
                    ), o administrador ({status.suggestedAdminName || 'ADM'}) precisa primeiro concluir o acesso inicial do sistema e definir sua senha em{' '}
                    <strong>Configurações &rarr; Equipe</strong>.
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-2 leading-relaxed">
                  <p className="font-semibold">
                    O que fazer agora:
                  </p>
                  <p>
                    Se você faz parte da {portalHint === 'agencia' ? 'Agência' : 'equipe de Design'}, peça ao responsável da Comunicação/Marketing para entrar no painel principal, cadastrar/definir sua senha em Configurações e confirmar se o acesso está ativo.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setAllowAdminBootstrapFromPortal(true)}
                  className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors"
                >
                  Sou o administrador ({status.suggestedAdminName || 'ADM'}) · Configurar acesso inicial
                </button>
              </div>
            ) : status.bootstrapRequired ? (
              <>
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                    <ShieldCheck className="w-4 h-4" />
                    <span>Primeiro acesso administrativo</span>
                  </div>
                  <h2 className="font-display text-2xl font-extrabold text-slate-900">
                    Definir senha do ADM
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Configure a senha inicial do perfil administrador ({status.suggestedAdminName || 'ADM'}). Depois de entrar, você poderá cadastrar logins e senhas individuais para toda a equipe de Comunicação, Design e Agência em Configurações.
                  </p>
                </div>

                {onGoogleCloudLogin && (
                  <div className="p-3.5 rounded-2xl bg-emerald-50/80 border border-emerald-200 space-y-2.5">
                    <div className="flex items-start gap-2 text-xs text-emerald-950">
                      <Cloud className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <p className="leading-relaxed">
                        <strong>Já salvou suas configurações na nuvem antes?</strong> Entre com sua conta Google ADM para restaurar usuários, banners, peças e senhas automaticamente sem precisar criar senha novamente.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy || cloudSyncing}
                      onClick={async () => {
                        setErrorMsg('');
                        setBusy(true);
                        try {
                          await onGoogleCloudLogin();
                        } catch (err) {
                          setErrorMsg(
                            err instanceof Error
                              ? err.message
                              : 'Não foi possível entrar com a conta Google.'
                          );
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-white hover:bg-emerald-50 text-slate-900 border border-emerald-300 shadow-2xs transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <Cloud className="w-4 h-4 text-emerald-600" />
                      <span>
                        {busy || cloudSyncing
                          ? 'Sincronizando dados da nuvem...'
                          : 'Entrar com Google e Restaurar da Nuvem (ADM)'}
                      </span>
                    </button>
                  </div>
                )}

                <form onSubmit={handleBootstrapSubmit} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Login do Administrador
                    </label>
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="ex: mauricio"
                      autoComplete="username"
                      className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Criar senha de acesso (mín. 6 caracteres)
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Digite uma senha forte"
                        autoComplete="new-password"
                        className="w-full px-3.5 py-2.5 pr-10 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Confirmar senha
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repita a senha"
                      autoComplete="new-password"
                      className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:bg-white"
                    />
                  </div>

                  {errorMsg && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    style={{ backgroundColor: status.brandPrimaryColor }}
                    className="w-full py-3 px-4 rounded-xl text-sm font-bold text-white shadow-sm hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <UserCheck className="w-4 h-4" />
                    <span>
                      {busy ? 'Salvando acesso...' : 'Ativar ADM e entrar no painel'}
                    </span>
                  </button>
                </form>
              </>
            ) : mode === 'login' ? (
              <>
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500">
                    <Lock className="w-3.5 h-3.5" />
                    <span>
                      {portalHint === 'agencia'
                        ? 'Acesso exclusivo · Portal da Agência'
                        : portalHint === 'design'
                          ? 'Acesso exclusivo · Fila de Design'
                          : 'Acesso restrito à equipe autorizada'}
                    </span>
                  </div>
                  <h2 className="font-display text-2xl font-extrabold text-slate-900">
                    Entrar no aplicativo
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Use seu login e senha individuais. Suas permissões de visualização e edição seguem o perfil definido pelo administrador.
                  </p>
                </div>

                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="login-username"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Login do usuário
                    </label>
                    <input
                      id="login-username"
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="ex: mauricio, design, agencia..."
                      autoComplete="username"
                      className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="login-password"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Senha
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setMode('reset');
                          setErrorMsg('');
                          setPassword('');
                          setConfirmPassword('');
                        }}
                        className="text-xs font-semibold text-indigo-700 hover:underline"
                      >
                        Esqueci / redefinir senha
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Digite sua senha"
                        autoComplete="current-password"
                        className="w-full px-3.5 py-2.5 pr-10 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900 focus:bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {errorMsg && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    style={{ backgroundColor: status.brandPrimaryColor }}
                    className="w-full py-3 px-4 rounded-xl text-sm font-bold text-white shadow-sm hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <span>{busy ? 'Entrando...' : 'Entrar no painel'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  {onGoogleCloudLogin && (
                    <button
                      type="button"
                      disabled={busy || cloudSyncing}
                      onClick={async () => {
                        setErrorMsg('');
                        setBusy(true);
                        try {
                          await onGoogleCloudLogin();
                        } catch (err) {
                          setErrorMsg(
                            err instanceof Error
                              ? err.message
                              : 'Falha ao autenticar com o Google.'
                          );
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <Cloud className="w-4 h-4 text-emerald-600" />
                      <span>
                        {cloudSyncing
                          ? 'Sincronizando nuvem...'
                          : 'Entrar com Google (Sincronização Nuvem)'}
                      </span>
                    </button>
                  )}
                </form>
              </>
            ) : (
              <>
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700">
                    <KeyRound className="w-4 h-4" />
                    <span>Redefinição de senha</span>
                  </div>
                  <h2 className="font-display text-2xl font-extrabold text-slate-900">
                    Criar nova senha
                  </h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Digite seu login e o código único de 8 dígitos gerado pelo ADM em Configurações. Se ainda não possui o código, solicite ao administrador do setor.
                  </p>
                </div>

                <form onSubmit={handleResetSubmit} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Seu login
                    </label>
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="ex: mauricio"
                      className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Código de recuperação (enviado pelo ADM)
                    </label>
                    <input
                      type="text"
                      required
                      value={recoveryCode}
                      onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())}
                      placeholder="EX: A7K2-9M4P"
                      className="w-full px-3.5 py-2.5 text-sm font-mono uppercase bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:bg-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Nova senha
                      </label>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Mín. 6 caracteres"
                        className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Confirmar senha
                      </label>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repita a senha"
                        className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:bg-white"
                      />
                    </div>
                  </div>

                  {errorMsg && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
                      {errorMsg}
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setErrorMsg('');
                      }}
                      className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 whitespace-nowrap"
                    >
                      Voltar
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="flex-1 py-2.5 px-4 rounded-xl text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {busy ? 'Redefinindo...' : 'Salvar nova senha e entrar'}
                    </button>
                  </div>
                </form>
              </>
            )}
          </motion.div>

          {/* Footer helper for Internal Company Sectors wanting to submit a request */}
          <div className="pt-6 mt-6 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-500">
              É de outro setor e quer abrir uma solicitação?
            </div>
            <button
              type="button"
              onClick={onOpenClientForm}
              title={formUrl}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 transition-colors whitespace-nowrap shrink-0"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Abrir formulário de clientes</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
