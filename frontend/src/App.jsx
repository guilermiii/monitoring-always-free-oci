import React, { useState, useEffect } from 'react';
import {
  HardDrive,
  Cpu,
  Server,
  Database,
  Network,
  Globe,
  SlidersHorizontal,
  ShieldCheck,
  AlertCircle,
  RefreshCw,
  ShieldAlert,
  Lock,
  Boxes,
  Package,
  Archive,
  KeyRound,
  FileBadge,
  Bell,
  Waypoints,
} from 'lucide-react';
import Header from './components/Header';
import MetricCard from './components/MetricCard';
import OrphanAlert from './components/OrphanAlert';
import OrphanIpAlert from './components/OrphanIpAlert';
import BurnRateCard from './components/BurnRateCard';
import ResourceInventory from './components/ResourceInventory';
import LoginModal from './components/LoginModal';
import LockScreen from './components/LockScreen';
import { AuthProvider, useAuth } from './context/AuthContext';

function Dashboard() {
  const { isAdmin, user, logout } = useAuth();
  const [theme, setTheme] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('theme') || 'light';
    }
    return 'light';
  });

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    try {
      localStorage.setItem('theme', theme);
    } catch (e) {}
  }, [theme]);

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const [viewMode, setViewMode] = useState(() => {
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/portfolio')) {
      return 'portfolio';
    }
    return 'gate';
  });
  const [summary, setSummary] = useState(null);
  const [instances, setInstances] = useState([]);
  const [volumes, setVolumes] = useState([]);
  const [networkInv, setNetworkInv] = useState({
    vcns: [],
    public_ips: [],
    unassigned_ips: [],
    load_balancers: [],
    gateways: [],
    subnets: [],
    bastions: [],
    ipsec_connections: [],
  });
  const [databaseInv, setDatabaseInv] = useState([]);
  const [kubernetesInv, setKubernetesInv] = useState({ clusters: [], node_pools: [], ocir_repositories: [] });
  const [storageExtras, setStorageExtras] = useState({ volume_backups: [], buckets: [] });
  const [databaseExtras, setDatabaseExtras] = useState({ nosql_tables: [], mysql_systems: [] });
  const [securityExtrasInv, setSecurityExtrasInv] = useState({
    vaults: [],
    secrets: [],
    certificates: [],
    alarms: [],
    notification_topics: [],
  });
  const [activeTab, setActiveTab] = useState('catalog');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [syncWarning, setSyncWarning] = useState(null);

  const fetchData = async () => {
    try {
      setError(null);
      const [
        sumRes,
        volRes,
        netRes,
        dbRes,
        instRes,
        k8sRes,
        stExtRes,
        dbExtRes,
        secRes,
      ] = await Promise.all([
        fetch('/api/v1/summary'),
        fetch('/api/v1/storage/volumes'),
        fetch('/api/v1/network/inventory'),
        fetch('/api/v1/database/inventory'),
        fetch('/api/v1/compute/instances'),
        fetch('/api/v1/kubernetes/inventory'),
        fetch('/api/v1/storage/extras'),
        fetch('/api/v1/database/extras'),
        fetch('/api/v1/security/inventory'),
      ]);

      if (!sumRes.ok) {
        throw new Error(`Erro ao consultar resumo: HTTP ${sumRes.status}`);
      }
      const sumData = await sumRes.json();
      setSummary(sumData);

      if (volRes.ok) setVolumes(await volRes.json());
      if (netRes.ok) setNetworkInv(await netRes.json());
      if (dbRes.ok) setDatabaseInv(await dbRes.json());
      if (instRes.ok) setInstances(await instRes.json());
      if (k8sRes.ok) setKubernetesInv(await k8sRes.json());
      if (stExtRes.ok) setStorageExtras(await stExtRes.json());
      if (dbExtRes.ok) setDatabaseExtras(await dbExtRes.json());
      if (secRes.ok) setSecurityExtrasInv(await secRes.json());
    } catch (err) {
      console.error(err);
      setError(err.message || 'Falha ao conectar à API');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const handleSyncClick = async () => {
    if (!isAdmin) {
      setSyncWarning(
        'A sincronização direta contra as APIs da Oracle Cloud é restrita ao administrador para proteger as cotas da nuvem. O dashboard é atualizado automaticamente a cada 20 minutos.'
      );
      setIsLoginModalOpen(true);
      return;
    }

    setRefreshing(true);
    setSyncWarning(null);
    try {
      const res = await fetch('/api/v1/refresh', { method: 'POST' });
      if (!res.ok) {
        if (res.status === 401) {
          setIsLoginModalOpen(true);
          throw new Error('Sessão expirada. Faça login novamente.');
        }
        throw new Error('Falha na sincronização imediata');
      }
      await fetchData();
    } catch (err) {
      console.error(err);
      setError(err.message);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 60000);
    return () => clearInterval(interval);
  }, [isAdmin]);

  const scrollToSection = (tabName) => {
    setActiveTab(tabName);
    const el = document.getElementById('resource-inventory');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleLogout = async () => {
    await logout();
    setViewMode('gate');
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', '/');
    }
  };

  if (!isAdmin && viewMode === 'gate') {
    return (
      <LockScreen
        onEnterPortfolio={() => {
          setViewMode('portfolio');
          if (typeof window !== 'undefined') {
            window.history.pushState({}, '', '/portfolio');
          }
        }}
      />
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0D1117] flex flex-col items-center justify-center text-slate-400 gap-4">
        <RefreshCw className="w-8 h-8 text-red-500 animate-spin" />
        <p className="text-sm font-medium">Carregando métricas da Oracle Cloud...</p>
      </div>
    );
  }

  // Quotas & Metrics extraction (OCI Always Free 2026 defaults)
  const blockStorage = summary?.storage?.block_storage || {};
  const objectStorage = summary?.storage?.object_storage || {};
  const computeAmpere = summary?.compute?.ampere_a1 || {};
  const computeMicro = summary?.compute?.amd_micro || {};
  const ampereLimitOcpus = computeAmpere.limit_ocpus || 2;
  const ampereLimitMem = computeAmpere.limit_memory_gb || 12;
  const objTotalGb = objectStorage.total_gb ?? ((objectStorage.standard_gb || 0) + (objectStorage.archive_gb || 0));
  const objLimitTotalGb = objectStorage.limit_total_gb || 20;
  const objTotalPct = objectStorage.total_percentage ?? ((objTotalGb / objLimitTotalGb) * 100);

  const networking = summary?.networking || {};
  const vcn = networking.vcn || { active_vcns: 0, limit_vcns: 2, percentage: 0, status: 'safe' };
  const publicIp = networking.public_ip || { reserved_count: 0, reserved_limit: 1, unassigned_reserved_count: 0, ephemeral_count: 0, total_active_ips: 0, percentage: 0, status: 'safe' };
  const loadBalancer = networking.load_balancer || { flexible_lb_count: 0, limit_flexible_lb: 1, nlb_count: 0, limit_nlb: 1, non_compliant_count: 0, status: 'safe' };
  const bastion = networking.bastion || { active_bastions: 0, limit_bastions: 2, percentage: 0, status: 'safe' };
  const gateways = networking.gateways || { internet_gateways: 0, nat_gateways: 0, service_gateways: 0, subnets_count: 0, ipsec_connections: 0, limit_ipsec_connections: 50, ipsec_percentage: 0, status: 'safe' };

  const database = summary?.database?.autonomous_database || { active_count: 0, limit_count: 2, allocated_storage_gb: 0, limit_storage_gb: 40, percentage: 0, status: 'safe' };
  const nosql = summary?.database?.nosql || { active_tables: 0, limit_tables: 3, allocated_storage_gb: 0, limit_storage_gb: 75, percentage: 0, status: 'safe' };
  const mysql = summary?.database?.mysql_heatwave || { active_instances: 0, limit_instances: 1, allocated_storage_gb: 0, limit_storage_gb: 50, percentage: 0, status: 'safe' };

  const kubernetes = summary?.kubernetes || {
    oke_clusters_count: 0,
    basic_clusters_count: 0,
    enhanced_clusters_count: 0,
    node_pools_count: 0,
    total_worker_nodes: 0,
    ocir_repos_count: 0,
    ocir_storage_mb: 0,
    limit_ocir_storage_mb: 500,
    ocir_percentage: 0,
    status: 'safe',
  };

  const secExtras = summary?.security_extras || {};
  const vault = secExtras.vault || { active_vaults: 0, secrets_count: 0, limit_secrets: 150, limit_hsm_key_versions: 20, percentage: 0, status: 'safe' };
  const certs = secExtras.certificates || { ca_count: 0, limit_ca: 5, certificates_count: 0, limit_certificates: 150, percentage: 0, status: 'safe' };
  const obsExtras = secExtras.observability || { alarms_count: 0, notification_topics_count: 0, status: 'safe' };

  const alwaysFreeCatalog = summary?.always_free_catalog || [];
  const burnRate = summary?.burn_rate || {};
  const network = summary?.network || {};

  const backupsCount = blockStorage.volume_backups_count || 0;
  const backupsLimit = blockStorage.limit_volume_backups || 5;
  const backupsPct = (backupsCount / backupsLimit) * 100;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0D1117] text-slate-800 dark:text-slate-100 flex flex-col selection:bg-red-500 selection:text-white transition-colors duration-200">
      <Header
        tenancy={summary?.tenancy}
        collectedAt={summary?.collected_at}
        apiUsage={summary?.api_usage}
        isRefreshing={refreshing}
        onRefresh={handleSyncClick}
        isAdmin={isAdmin}
        user={user}
        onLogout={handleLogout}
        onOpenLogin={() => {
          setSyncWarning(null);
          setIsLoginModalOpen(true);
        }}
        theme={theme}
        onToggleTheme={handleToggleTheme}
      />

      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 space-y-8 flex-1">
        {/* Portfolio Mode Notice Banner */}
        {!isAdmin && (
          <div className="p-4 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
            <div className="flex items-center gap-3">
              <ShieldAlert className="w-5 h-5 text-indigo-500 dark:text-indigo-400 shrink-0" />
              <span>
                <strong>Modo Portfólio (OCI Always Free 2026 • OKE Basic ARM64):</strong> Os dados de infraestrutura, OCIDs e identificadores foram anonimizados para proteção contra ataques. O coletor assíncrono atualiza o cache automaticamente a cada 20 minutos.
              </span>
            </div>
            <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
              <button
                onClick={() => {
                  setViewMode('gate');
                  if (typeof window !== 'undefined') window.history.pushState({}, '', '/');
                }}
                className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors"
              >
                Voltar à Trava
              </button>
              <button
                onClick={() => {
                  setSyncWarning(null);
                  setIsLoginModalOpen(true);
                }}
                className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-700 dark:text-indigo-200 flex items-center gap-1.5 transition-colors"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Login Admin</span>
              </button>
            </div>
          </div>
        )}

        {/* Error notification */}
        {error && (
          <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-rose-500 dark:text-rose-400" />
              <span>{error}</span>
            </div>
            <button
              onClick={fetchData}
              className="text-xs px-3 py-1 rounded bg-rose-500/20 hover:bg-rose-500/30 font-medium"
            >
              Tentar Novamente
            </button>
          </div>
        )}

        {/* Alerts Section */}
        <div className="space-y-4">
          <OrphanAlert
            count={blockStorage.orphan_volumes_count}
            wastedGb={blockStorage.orphan_wasted_gb}
            onScrollToVolumes={() => scrollToSection('volumes')}
          />

          <OrphanIpAlert
            count={publicIp.unassigned_reserved_count}
            onScrollToIps={() => scrollToSection('ips')}
          />

          {kubernetes.enhanced_clusters_count > 0 && (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="w-5 h-5 text-rose-500 shrink-0" />
                <span>
                  <strong>Alerta de Custo OKE:</strong> Detectado {kubernetes.enhanced_clusters_count} cluster(s) do tipo <code>ENHANCED_CLUSTER</code> (tarifa horária fixa de control plane). Utilize <code>BASIC_CLUSTER</code> para manter custo $0.
                </span>
              </div>
              <button
                onClick={() => scrollToSection('kubernetes')}
                className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold shrink-0"
              >
                Ver OKE
              </button>
            </div>
          )}

          {loadBalancer.non_compliant_count > 0 && (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="w-5 h-5 text-rose-500 shrink-0" />
                <span>
                  <strong>Alerta de Custo Load Balancer:</strong> Detectado {loadBalancer.non_compliant_count} Load Balancer(s) fora do shape Always Free (ex.: default <code>100Mbps</code> do OKE CCM). Configure NLB ou Flexible 10 Mbps.
                </span>
              </div>
              <button
                onClick={() => scrollToSection('lbs')}
                className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold shrink-0"
              >
                Ver LBs
              </button>
            </div>
          )}
        </div>

        {/* 1. SEÇÃO: Projeção Mensal & Taxa de Queima */}
        <div className="w-full">
          <BurnRateCard
            burnRate={burnRate}
            computeAmpere={computeAmpere}
            network={network}
          />
        </div>

        {/* 2. SEÇÃO: Compute & Kubernetes (OKE) */}
        <div className="space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-300 uppercase tracking-wider flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-red-500"></span>
              Compute & Kubernetes (Always Free 2026)
            </h2>
            <span className="text-xs text-slate-500">Ampere A1 (2 OCPU / 12 GB) • AMD Micro • OKE Basic • OCIR</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {/* Compute Ampere A1 (Arm) */}
            <MetricCard
              title="Compute Ampere A1 (Arm)"
              subtitle={`Instâncias Flex\n(${ampereLimitOcpus} OCPUs / ${ampereLimitMem} GB)`}
              icon={Cpu}
              percentage={Math.max(
                ((computeAmpere.ocpus_allocated || 0) / ampereLimitOcpus) * 100,
                ((computeAmpere.memory_gb_allocated || 0) / ampereLimitMem) * 100
              )}
              status={computeAmpere.status}
              dualBars={[
                {
                  label: 'CPU (OCPUs)',
                  used: `${computeAmpere.ocpus_allocated || 0} OCPU`,
                  limit: `${ampereLimitOcpus} OCPUs`,
                  percentage: ((computeAmpere.ocpus_allocated || 0) / ampereLimitOcpus) * 100,
                  barColor: ((computeAmpere.ocpus_allocated || 0) / ampereLimitOcpus) >= 0.9 ? 'bg-rose-500' : 'bg-emerald-500',
                },
                {
                  label: 'Memória RAM',
                  used: `${computeAmpere.memory_gb_allocated || 0} GB`,
                  limit: `${ampereLimitMem} GB`,
                  percentage: ((computeAmpere.memory_gb_allocated || 0) / ampereLimitMem) * 100,
                  barColor: ((computeAmpere.memory_gb_allocated || 0) / ampereLimitMem) >= 0.9 ? 'bg-rose-500' : 'bg-emerald-500',
                },
              ]}
            >
              <div className="flex justify-between">
                <span>Status:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {((computeAmpere.ocpus_allocated || 0) < ampereLimitOcpus && (computeAmpere.memory_gb_allocated || 0) < ampereLimitMem) ? 'Slots Livres' : 'Limite Atingido'}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Cota 2026:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">Até {ampereLimitOcpus} OCPUs / {ampereLimitMem} GB ($0)</span>
              </div>
              <div className="flex justify-between">
                <span>Instâncias Ativas:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">{computeAmpere.instances_count || 0}</span>
              </div>
            </MetricCard>

            {/* Compute AMD Micro */}
            <MetricCard
              title="Compute AMD Micro"
              subtitle="VM.Standard.E2.1.Micro (1/8 OCPU / 1 GB)"
              icon={Server}
              used={computeMicro.active_instances || 0}
              limit={computeMicro.limit_instances || 2}
              unit="Instâncias"
              percentage={((computeMicro.active_instances || 0) / (computeMicro.limit_instances || 2)) * 100}
              status={computeMicro.status}
            >
              <div className="flex justify-between">
                <span>Status:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {(computeMicro.active_instances || 0) < (computeMicro.limit_instances || 2) ? 'Slots Livres' : 'Limite Atingido'}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Permitido:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">Até 2 VMs x86 gratuitas</span>
              </div>
            </MetricCard>

            {/* OKE Basic Cluster */}
            <MetricCard
              title="Kubernetes OKE"
              subtitle="Control Plane Basic ($0)"
              icon={Boxes}
              used={kubernetes.oke_clusters_count || 0}
              limit="Basic ($0)"
              unit="Clusters"
              percentage={kubernetes.enhanced_clusters_count > 0 ? 100 : (kubernetes.oke_clusters_count > 0 ? 50 : 0)}
              status={kubernetes.enhanced_clusters_count > 0 ? 'danger' : 'safe'}
            >
              <div className="flex justify-between">
                <span>Clusters Basic ($0):</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{kubernetes.basic_clusters_count || 0}</span>
              </div>
              <div className="flex justify-between">
                <span>Node Pools / Nós:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {kubernetes.node_pools_count || 0} pool(s) • {kubernetes.total_worker_nodes || 0} nó(s)
                </span>
              </div>
              {kubernetes.enhanced_clusters_count > 0 && (
                <div className="flex justify-between text-rose-600 dark:text-rose-400 font-semibold">
                  <span>Enhanced (Pago):</span>
                  <span>{kubernetes.enhanced_clusters_count}</span>
                </div>
              )}
            </MetricCard>

            {/* Container Registry (OCIR) */}
            <MetricCard
              title="Container Registry (OCIR)"
              subtitle="Imagens Docker / OCI"
              icon={Package}
              used={kubernetes.ocir_storage_mb || 0}
              limit={kubernetes.limit_ocir_storage_mb || 500}
              unit="MB"
              percentage={kubernetes.ocir_percentage || 0}
              status={kubernetes.ocir_percentage >= 90 ? 'danger' : (kubernetes.ocir_percentage >= 75 ? 'warning' : 'safe')}
            >
              <div className="flex justify-between">
                <span>Repositórios Ativos:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">{kubernetes.ocir_repos_count || 0}</span>
              </div>
              <div className="flex justify-between">
                <span>Estado:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {(kubernetes.ocir_repos_count || 0) > 0 ? 'Provisionado' : 'Disponível • $0'}
                </span>
              </div>
            </MetricCard>
          </div>
        </div>

        {/* 3. SEÇÃO: Armazenamento (Block, Backups & Object Storage) */}
        <div className="space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-300 uppercase tracking-wider flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-amber-500"></span>
              Armazenamento Always Free
            </h2>
            <span className="text-xs text-slate-500">200 GB Block/Boot • 5 Volume Backups • 20 GB Object Storage</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {/* Block Storage */}
            <MetricCard
              title="Armazenamento de Blocos"
              subtitle="Boot + Block Volumes (Balanced)"
              icon={HardDrive}
              used={blockStorage.total_allocated_gb || 0}
              limit={blockStorage.limit_gb || 200}
              unit="GB"
              percentage={blockStorage.percentage || 0}
              status={blockStorage.status}
            >
              <div className="flex justify-between">
                <span>Boot Volumes:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">{blockStorage.boot_volumes_count || 0}</span>
              </div>
              <div className="flex justify-between">
                <span>Block Volumes (ex.: NFS):</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">{blockStorage.block_volumes_count || 0}</span>
              </div>
              {blockStorage.orphan_volumes_count > 0 && (
                <div className="flex justify-between text-amber-600 dark:text-amber-400 font-medium">
                  <span>Discos Órfãos:</span>
                  <span>{blockStorage.orphan_volumes_count} ({blockStorage.orphan_wasted_gb} GB)</span>
                </div>
              )}
            </MetricCard>

            {/* Volume Backups */}
            <MetricCard
              title="Volume Backups"
              subtitle="Snapshots Boot & Block"
              icon={Archive}
              used={backupsCount}
              limit={backupsLimit}
              unit="Backups"
              percentage={backupsPct}
              status={backupsPct >= 90 ? 'danger' : (backupsPct >= 75 ? 'warning' : 'safe')}
            >
              <div className="flex justify-between">
                <span>Permitido:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">Até 5 backups gratuitos</span>
              </div>
              <div className="flex justify-between">
                <span>Estado:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {backupsCount > 0 ? 'Provisionado' : 'Disponível • $0'}
                </span>
              </div>
            </MetricCard>

            {/* Object Storage (20 GB Combinados) */}
            <MetricCard
              title="Armazenamento de Objetos"
              subtitle="Standard + Infrequent + Archive"
              icon={Database}
              used={objTotalGb}
              limit={objLimitTotalGb}
              unit="GB"
              percentage={objTotalPct}
              status={objectStorage.status}
            >
              <div className="flex justify-between">
                <span>Standard / Infreq. / Archive:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium font-mono">
                  {objectStorage.standard_gb || 0} / {objectStorage.infrequent_access_gb || 0} / {objectStorage.archive_gb || 0} GB
                </span>
              </div>
              <div className="flex justify-between">
                <span>Total de Buckets:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">{objectStorage.bucket_count || 0}</span>
              </div>
            </MetricCard>
          </div>
        </div>

        {/* 4. SEÇÃO: Rede & Conectividade Always Free */}
        <div className="space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-300 uppercase tracking-wider flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-blue-500"></span>
              Rede & Conectividade Always Free
            </h2>
            <span className="text-xs text-slate-500">VCNs • Gateways • IP Fixo • Load Balancer • Bastion • Site-to-Site VPN</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-5">
            {/* VCNs + Gateways */}
            <MetricCard
              title="VCNs & Gateways"
              subtitle="Redes, Subnets, IGW/NAT/SGW"
              icon={Network}
              used={vcn.active_vcns || 0}
              limit={vcn.limit_vcns || 2}
              unit="VCNs"
              percentage={vcn.percentage || 0}
              status={vcn.status}
            >
              <div className="flex justify-between">
                <span>Subnets Ativas:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">{gateways.subnets_count || 0}</span>
              </div>
              <div className="flex justify-between">
                <span>IGW / NAT / SGW:</span>
                <span className="text-slate-800 dark:text-slate-200 font-mono font-medium">
                  {gateways.internet_gateways || 0} / {gateways.nat_gateways || 0} / {gateways.service_gateways || 0}
                </span>
              </div>
            </MetricCard>

            {/* Public IPs */}
            <MetricCard
              title="IPs Públicos"
              subtitle="1 IP Fixo + Efêmeros"
              icon={Globe}
              used={publicIp.reserved_count || 0}
              limit={`${publicIp.reserved_limit || 1} Fixo`}
              unit={(publicIp.ephemeral_count || 0) > 0 ? `(+${publicIp.ephemeral_count} ef.)` : ''}
              percentage={publicIp.percentage || 0}
              status={publicIp.status}
            >
              <div className="flex justify-between">
                <span>Fixos / Efêmeros:</span>
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                  {publicIp.reserved_count || 0} / {publicIp.ephemeral_count || 0}
                </span>
              </div>
              {publicIp.unassigned_reserved_count > 0 ? (
                <div className="flex justify-between text-rose-600 dark:text-rose-400 font-semibold">
                  <span>IP Fixo Ocioso:</span>
                  <span>{publicIp.unassigned_reserved_count}</span>
                </div>
              ) : (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                  <span>Vínculo:</span>
                  <span>Todos Vinculados</span>
                </div>
              )}
            </MetricCard>

            {/* Load Balancers */}
            <MetricCard
              title="Load Balancers"
              subtitle="Flexible 10 Mbps + NLB"
              icon={SlidersHorizontal}
              used={(loadBalancer.flexible_lb_count || 0) + (loadBalancer.nlb_count || 0)}
              limit="2"
              unit="(1 ALB + 1 NLB)"
              percentage={(((loadBalancer.flexible_lb_count || 0) + (loadBalancer.nlb_count || 0)) / 2) * 100}
              status={loadBalancer.status}
            >
              <div className="flex justify-between">
                <span>Flexible (10 Mbps):</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">{loadBalancer.flexible_lb_count || 0} / 1</span>
              </div>
              <div className="flex justify-between">
                <span>Network LB (NLB):</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">{loadBalancer.nlb_count || 0} / 1</span>
              </div>
            </MetricCard>

            {/* Bastion Service */}
            <MetricCard
              title="OCI Bastion Service"
              subtitle="Acesso Zero-Trust Privado"
              icon={ShieldCheck}
              used={bastion.active_bastions || 0}
              limit={bastion.limit_bastions || 2}
              unit="Bastions"
              percentage={bastion.percentage || 0}
              status={bastion.status}
            >
              <div className="flex justify-between">
                <span>Permitido:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">Até 2 Bastions ($0)</span>
              </div>
              <div className="flex justify-between">
                <span>SSH / Túnel K8s:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">Incluso (TTL 3h)</span>
              </div>
            </MetricCard>

            {/* Site-to-Site VPN (IPSec) */}
            <MetricCard
              title="Site-to-Site VPN"
              subtitle="Túneis IPSec Gerenciados"
              icon={Waypoints}
              used={gateways.ipsec_connections || 0}
              limit={gateways.limit_ipsec_connections || 50}
              unit="IPSec"
              percentage={gateways.ipsec_percentage || 0}
              status={gateways.status}
            >
              <div className="flex justify-between">
                <span>Permitido:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">Até 50 conexões ($0)</span>
              </div>
              <div className="flex justify-between">
                <span>Estado:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {(gateways.ipsec_connections || 0) > 0 ? 'Provisionado' : 'Disponível • $0'}
                </span>
              </div>
            </MetricCard>
          </div>
        </div>

        {/* 5. SEÇÃO: Bancos de Dados Always Free */}
        <div className="space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-300 uppercase tracking-wider flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-purple-500"></span>
              Bancos de Dados Always Free
            </h2>
            <span className="text-xs text-slate-500">Autonomous DB (2) • Oracle NoSQL (3 tabelas) • MySQL HeatWave (1)</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {/* Autonomous Database */}
            <MetricCard
              title="Autonomous Database"
              subtitle="ATP, ADW, JSON ou APEX"
              icon={Database}
              used={`${database.active_count || 0} DB`}
              limit={`${database.limit_count || 2} Bancos`}
              unit=""
              percentage={database.percentage || 0}
              status={database.status}
            >
              <div className="flex justify-between">
                <span>Armazenamento:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {database.allocated_storage_gb || 0} / {database.limit_storage_gb || 40} GB
                </span>
              </div>
              <div className="flex justify-between">
                <span>Estado:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {(database.active_count || 0) > 0 ? 'Provisionado' : 'Disponível • $0'}
                </span>
              </div>
            </MetricCard>

            {/* Oracle NoSQL Database */}
            <MetricCard
              title="Oracle NoSQL Database"
              subtitle="25 GB/tabela • 133M ops/mês"
              icon={Database}
              used={nosql.active_tables || 0}
              limit={nosql.limit_tables || 3}
              unit="Tabelas"
              percentage={nosql.percentage || 0}
              status={nosql.status}
            >
              <div className="flex justify-between">
                <span>Armazenamento:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {nosql.allocated_storage_gb || 0} / {nosql.limit_storage_gb || 75} GB
                </span>
              </div>
              <div className="flex justify-between">
                <span>Estado:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {(nosql.active_tables || 0) > 0 ? 'Provisionado' : 'Disponível • $0'}
                </span>
              </div>
            </MetricCard>

            {/* MySQL HeatWave */}
            <MetricCard
              title="MySQL HeatWave"
              subtitle="Shape MySQL.Free (50 GB + 50 GB bkp)"
              icon={Database}
              used={mysql.active_instances || 0}
              limit={mysql.limit_instances || 1}
              unit="Instância"
              percentage={mysql.percentage || 0}
              status={mysql.status}
            >
              <div className="flex justify-between">
                <span>Armazenamento:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {mysql.allocated_storage_gb || 0} / {mysql.limit_storage_gb || 50} GB
                </span>
              </div>
              <div className="flex justify-between">
                <span>Estado:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {(mysql.active_instances || 0) > 0 ? 'Provisionado' : 'Disponível • $0'}
                </span>
              </div>
            </MetricCard>
          </div>
        </div>

        {/* 6. SEÇÃO: Segurança, Segredos & Serviços Extras Always Free */}
        <div className="space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-300 uppercase tracking-wider flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
              Segurança, Segredos & Serviços Extras Always Free
            </h2>
            <span className="text-xs text-slate-500">OCI Vault (KMS & Secrets) • Certificates • Monitoring & ONS</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {/* OCI Vault */}
            <MetricCard
              title="OCI Vault (KMS & Secrets)"
              subtitle="20 chaves HSM + 150 secrets"
              icon={KeyRound}
              used={vault.secrets_count || 0}
              limit={vault.limit_secrets || 150}
              unit="Secrets"
              percentage={vault.percentage || 0}
              status={vault.status}
            >
              <div className="flex justify-between">
                <span>Vaults Ativos:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">{vault.active_vaults || 0}</span>
              </div>
              <div className="flex justify-between">
                <span>Estado:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {(vault.active_vaults || 0) > 0 ? 'Provisionado' : 'Disponível • $0'}
                </span>
              </div>
            </MetricCard>

            {/* OCI Certificates */}
            <MetricCard
              title="OCI Certificates"
              subtitle="Até 5 CAs e 150 certificados"
              icon={FileBadge}
              used={certs.certificates_count || 0}
              limit={certs.limit_certificates || 150}
              unit="Certs"
              percentage={certs.percentage || 0}
              status={certs.status}
            >
              <div className="flex justify-between">
                <span>Certificate Authorities (CAs):</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">{certs.ca_count || 0} / {certs.limit_ca || 5}</span>
              </div>
              <div className="flex justify-between">
                <span>Estado:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {(certs.ca_count || 0) + (certs.certificates_count || 0) > 0 ? 'Provisionado' : 'Disponível • $0'}
                </span>
              </div>
            </MetricCard>

            {/* Monitoring Alarms & ONS Notifications */}
            <MetricCard
              title="Monitoring & Notifications"
              subtitle="500M datapoints • 1M HTTPS / 1k emails"
              icon={Bell}
              used={obsExtras.alarms_count || 0}
              limit="Always Free"
              unit="Alarmes"
              percentage={0}
              status="safe"
            >
              <div className="flex justify-between">
                <span>Tópicos ONS (Notifications):</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">{obsExtras.notification_topics_count || 0}</span>
              </div>
              <div className="flex justify-between">
                <span>Estado:</span>
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {(obsExtras.alarms_count || 0) + (obsExtras.notification_topics_count || 0) > 0 ? 'Provisionado' : 'Disponível • $0'}
                </span>
              </div>
            </MetricCard>
          </div>
        </div>

        {/* 7. SEÇÃO: Inventário Detalhado & Catálogo Always Free */}
        <ResourceInventory
          catalog={alwaysFreeCatalog}
          instances={instances}
          volumes={volumes}
          storageExtras={storageExtras}
          kubernetes={kubernetesInv}
          networkInv={networkInv}
          databases={databaseInv || []}
          databaseExtras={databaseExtras}
          securityExtras={securityExtrasInv}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
        />
      </main>

      {/* Login Modal */}
      <LoginModal
        isOpen={isLoginModalOpen}
        onClose={() => setIsLoginModalOpen(false)}
        onSuccess={() => fetchData()}
      />

      {/* Footer */}
      <footer className="border-t border-slate-200 dark:border-[#22272E] py-6 text-center text-xs text-slate-500 transition-colors">
        OCI Always Free Monitor (Padrão 2026) • Visibilidade completa de Compute, OKE, Armazenamento, Rede, Bancos de Dados e Segurança.
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Dashboard />
    </AuthProvider>
  );
}
