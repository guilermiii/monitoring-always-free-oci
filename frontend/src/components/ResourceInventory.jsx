import React, { useState } from 'react';
import {
  HardDrive,
  Network,
  Globe,
  SlidersHorizontal,
  Database,
  Search,
  Filter,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Boxes,
  KeyRound,
  LayoutGrid,
} from 'lucide-react';

export default function ResourceInventory({
  catalog = [],
  instances = [],
  volumes = [],
  storageExtras = { volume_backups: [], buckets: [] },
  kubernetes = { clusters: [], node_pools: [], ocir_repositories: [] },
  networkInv = {
    vcns: [],
    public_ips: [],
    unassigned_ips: [],
    load_balancers: [],
    gateways: [],
    subnets: [],
    bastions: [],
    ipsec_connections: [],
  },
  databases = [],
  databaseExtras = { nosql_tables: [], mysql_systems: [] },
  securityExtras = { vaults: [], secrets: [], certificates: [], alarms: [], notification_topics: [] },
  activeTab = 'catalog',
  setActiveTab,
}) {
  const [tab, setTab] = useState(activeTab);
  const [searchTerm, setSearchTerm] = useState('');
  const [catalogFilter, setCatalogFilter] = useState('all'); // 'all' | 'provisioned' | 'available'
  const [filterOrphanVolumes, setFilterOrphanVolumes] = useState(false);
  const [filterUnassignedIps, setFilterUnassignedIps] = useState(false);

  const currentTab = setActiveTab ? activeTab : tab;
  const changeTab = (t) => {
    if (setActiveTab) setActiveTab(t);
    else setTab(t);
  };

  const term = searchTerm.toLowerCase();

  const vcns = networkInv.vcns || [];
  const publicIps = networkInv.public_ips || [];
  const loadBalancers = networkInv.load_balancers || [];
  const gateways = networkInv.gateways || [];
  const subnets = networkInv.subnets || [];
  const bastions = networkInv.bastions || [];
  const ipsecConns = networkInv.ipsec_connections || [];

  const clusters = kubernetes.clusters || [];
  const nodePools = kubernetes.node_pools || [];
  const ocirRepos = kubernetes.ocir_repositories || [];

  const volumeBackups = storageExtras.volume_backups || [];
  const buckets = storageExtras.buckets || [];

  const nosqlTables = databaseExtras.nosql_tables || [];
  const mysqlSystems = databaseExtras.mysql_systems || [];

  const vaults = securityExtras.vaults || [];
  const secrets = securityExtras.secrets || [];
  const certificates = securityExtras.certificates || [];
  const alarms = securityExtras.alarms || [];
  const topics = securityExtras.notification_topics || [];

  const filteredCatalog = catalog.filter((item) => {
    if (catalogFilter === 'provisioned' && !item.provisioned) return false;
    if (catalogFilter === 'available' && item.provisioned) return false;
    if (!term) return true;
    return (
      item.name?.toLowerCase().includes(term) ||
      item.category?.toLowerCase().includes(term) ||
      item.usage_label?.toLowerCase().includes(term) ||
      item.notes?.toLowerCase().includes(term)
    );
  });

  const provisionedCount = catalog.filter((i) => i.provisioned).length;
  const availableCount = catalog.filter((i) => !i.provisioned).length;

  const filteredInstances = instances.filter((inst) => {
    if (!term) return true;
    return (
      inst.display_name?.toLowerCase().includes(term) ||
      inst.architecture?.toLowerCase().includes(term) ||
      inst.shape?.toLowerCase().includes(term) ||
      inst.id?.toLowerCase().includes(term) ||
      inst.compartment_name?.toLowerCase().includes(term)
    );
  });

  const filteredVolumes = volumes.filter((v) => {
    if (filterOrphanVolumes && !v.is_orphan) return false;
    if (!term) return true;
    return (
      v.display_name?.toLowerCase().includes(term) ||
      v.id?.toLowerCase().includes(term) ||
      v.compartment_name?.toLowerCase().includes(term)
    );
  });

  const filteredIps = publicIps.filter((ip) => {
    if (filterUnassignedIps && !ip.is_unassigned) return false;
    if (!term) return true;
    return (
      ip.ip_address?.toLowerCase().includes(term) ||
      ip.display_name?.toLowerCase().includes(term) ||
      ip.assigned_entity_id?.toLowerCase().includes(term)
    );
  });

  const filteredLbs = loadBalancers.filter((lb) => {
    if (!term) return true;
    return (
      lb.display_name?.toLowerCase().includes(term) ||
      lb.shape_name?.toLowerCase().includes(term) ||
      lb.ip_addresses?.some((ip) => ip.toLowerCase().includes(term))
    );
  });

  const orphanVolumeCount = volumes.filter((v) => v.is_orphan).length;
  const unassignedIpCount = publicIps.filter((ip) => ip.is_unassigned).length;
  const reservedIpCount = publicIps.filter((ip) => ip.lifetime === 'RESERVED').length;
  const ephemeralIpCount = publicIps.filter((ip) => ip.lifetime === 'EPHEMERAL').length;

  const k8sTotal = clusters.length + nodePools.length + ocirRepos.length;
  const storageTotal = volumes.length + volumeBackups.length + buckets.length;
  const netInfraTotal = vcns.length + gateways.length + subnets.length + bastions.length + ipsecConns.length;
  const dbsTotal = databases.length + nosqlTables.length + mysqlSystems.length;
  const secTotal = vaults.length + secrets.length + certificates.length + alarms.length + topics.length;

  const tabClass = (key) =>
    `flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold rounded-t-lg transition-all border-b-2 ${
      currentTab === key
        ? 'text-slate-900 dark:text-white border-red-500 bg-white dark:bg-[#161B22]'
        : 'text-slate-500 dark:text-slate-400 border-transparent hover:text-slate-800 dark:hover:text-slate-200'
    }`;

  return (
    <div id="resource-inventory" className="rounded-2xl bg-white dark:bg-[#161B22] border border-slate-200 dark:border-[#22272E] shadow-sm dark:shadow-lg overflow-hidden transition-colors">
      {/* Header */}
      <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">Inventário Completo & Catálogo Always Free 2026</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Recursos provisionados e não provisionados em todos os compartimentos da tenancy
          </p>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Buscar por nome, categoria, IP ou ID..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9 pr-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-red-500 w-full sm:w-72"
          />
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 px-4 pt-3 border-b border-slate-200 dark:border-slate-800/80 bg-slate-50 dark:bg-[#12161C]">
        <button onClick={() => changeTab('catalog')} className={tabClass('catalog')}>
          <LayoutGrid className="w-3.5 h-3.5" />
          <span>Catálogo Always Free ({catalog.length})</span>
        </button>

        <button onClick={() => changeTab('instances')} className={tabClass('instances')}>
          <Cpu className="w-3.5 h-3.5" />
          <span>Compute ({instances.length})</span>
        </button>

        <button onClick={() => changeTab('kubernetes')} className={tabClass('kubernetes')}>
          <Boxes className="w-3.5 h-3.5" />
          <span>Kubernetes & OCIR ({k8sTotal})</span>
        </button>

        <button onClick={() => changeTab('volumes')} className={tabClass('volumes')}>
          <HardDrive className="w-3.5 h-3.5" />
          <span>Storage & Buckets ({storageTotal})</span>
          {orphanVolumeCount > 0 && (
            <span className="px-1.5 py-0.2 text-[10px] rounded-full bg-amber-500/20 text-amber-500 font-bold">
              {orphanVolumeCount}
            </span>
          )}
        </button>

        <button onClick={() => changeTab('vcns')} className={tabClass('vcns')}>
          <Network className="w-3.5 h-3.5" />
          <span>Rede & Bastion ({netInfraTotal})</span>
        </button>

        <button onClick={() => changeTab('ips')} className={tabClass('ips')}>
          <Globe className="w-3.5 h-3.5" />
          <span>IPs Públicos ({publicIps.length})</span>
          {unassignedIpCount > 0 && (
            <span className="px-1.5 py-0.2 text-[10px] rounded-full bg-rose-500/20 text-rose-500 font-bold">
              {unassignedIpCount}
            </span>
          )}
        </button>

        <button onClick={() => changeTab('lbs')} className={tabClass('lbs')}>
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>Load Balancers ({loadBalancers.length})</span>
        </button>

        <button onClick={() => changeTab('dbs')} className={tabClass('dbs')}>
          <Database className="w-3.5 h-3.5" />
          <span>Bancos de Dados ({dbsTotal})</span>
        </button>

        <button onClick={() => changeTab('security')} className={tabClass('security')}>
          <KeyRound className="w-3.5 h-3.5" />
          <span>Segurança & Extras ({secTotal})</span>
        </button>
      </div>

      {/* Tab Contents */}
      <div className="overflow-x-auto">
        {/* 0. Catálogo Always Free (Provisionados vs Não Provisionados) */}
        {currentTab === 'catalog' && (
          <div>
            <div className="px-5 py-2.5 bg-slate-50 dark:bg-slate-900/40 flex flex-wrap justify-between items-center gap-2 text-xs text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <span>Visão unificada de todos os recursos cobertos pelo plano Always Free 2026</span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setCatalogFilter('all')}
                  className={`px-2.5 py-1 rounded text-xs font-medium border ${
                    catalogFilter === 'all'
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-transparent'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Todos ({catalog.length})
                </button>
                <button
                  onClick={() => setCatalogFilter('provisioned')}
                  className={`px-2.5 py-1 rounded text-xs font-medium border ${
                    catalogFilter === 'provisioned'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                  }`}
                >
                  Provisionados ({provisionedCount})
                </button>
                <button
                  onClick={() => setCatalogFilter('available')}
                  className={`px-2.5 py-1 rounded text-xs font-medium border ${
                    catalogFilter === 'available'
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border-indigo-500/30'
                  }`}
                >
                  Não Provisionados ({availableCount})
                </button>
              </div>
            </div>

            <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
              <thead className="bg-slate-100 dark:bg-[#12161C] text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Recurso Always Free</th>
                  <th className="py-3 px-4">Categoria</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Uso Atual</th>
                  <th className="py-3 px-4">Limite Gratuito (2026)</th>
                  <th className="py-3 px-4 text-right">Conformidade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-sans">
                {filteredCatalog.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400 dark:text-slate-500">
                      Nenhum recurso encontrado para o filtro selecionado.
                    </td>
                  </tr>
                ) : (
                  filteredCatalog.map((item) => (
                    <tr key={item.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">
                        <div className="font-semibold">{item.name}</div>
                        {item.notes && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{item.notes}</div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                          {item.category}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        {item.provisioned ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                            <CheckCircle2 className="w-3 h-3" />
                            Provisionado
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20">
                            Não Provisionado
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-800 dark:text-slate-200">{item.usage_label}</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{item.limit_label}</td>
                      <td className="py-3 px-4 text-right">
                        {item.cost_status === 'paid_risk' ? (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
                            Risco de Custo
                          </span>
                        ) : item.cost_status === 'warning' ? (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                            Atenção
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                            $0 Always Free
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* 1. Compute Instances Tab */}
        {currentTab === 'instances' && (
          <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
            <thead className="bg-slate-100 dark:bg-[#12161C] text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Nome</th>
                <th className="py-3 px-4">Arquitetura</th>
                <th className="py-3 px-4">CPU</th>
                <th className="py-3 px-4">Memória</th>
                <th className="py-3 px-4">Compartment</th>
                <th className="py-3 px-4 text-right">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-sans">
              {filteredInstances.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400 dark:text-slate-500">
                    Nenhuma instância computacional encontrada no momento.
                  </td>
                </tr>
              ) : (
                filteredInstances.map((inst) => (
                  <tr key={inst.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-3.5 px-4 font-medium text-slate-900 dark:text-white max-w-[220px] truncate" title={inst.display_name}>
                      <div className="flex items-center gap-2">
                        <Cpu className="w-4 h-4 text-red-500 shrink-0" />
                        <span className="font-semibold truncate">{inst.display_name}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 dark:text-slate-500 font-mono truncate mt-0.5">{inst.id}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                        {inst.architecture}
                      </span>
                      <span className="text-[10px] text-slate-400 dark:text-slate-500 block font-mono mt-0.5">{inst.shape}</span>
                    </td>
                    <td className="py-3.5 px-4 font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {inst.ocpus} {inst.ocpus === 1 ? 'OCPU' : 'OCPUs'}
                    </td>
                    <td className="py-3.5 px-4 font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {inst.memory_gb} GB
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300">{inst.compartment_name}</td>
                    <td className="py-3.5 px-4 text-right">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                        inst.lifecycle_state === 'RUNNING'
                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                          : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                      }`}>
                        {inst.lifecycle_state}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {/* 2. Kubernetes (OKE Clusters, Node Pools & OCIR) */}
        {currentTab === 'kubernetes' && (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            <div>
              <div className="px-5 py-2.5 bg-slate-50 dark:bg-slate-900/40 text-xs font-semibold text-slate-700 dark:text-slate-300">
                Clusters OKE ({clusters.length}) • Node Pools ({nodePools.length})
              </div>
              <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                <thead className="bg-slate-100 dark:bg-[#12161C] text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Cluster OKE</th>
                    <th className="py-3 px-4">Tipo</th>
                    <th className="py-3 px-4">Versão K8s</th>
                    <th className="py-3 px-4">Endpoint Privado</th>
                    <th className="py-3 px-4">Compartment</th>
                    <th className="py-3 px-4 text-right">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                  {clusters.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-400 dark:text-slate-500">
                        Nenhum cluster OKE provisionado (Control Plane BASIC_CLUSTER disponível gratuitamente).
                      </td>
                    </tr>
                  ) : (
                    clusters.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                          {c.name}
                          <div className="text-[10px] text-slate-400 font-mono truncate max-w-[240px]">{c.id}</div>
                        </td>
                        <td className="py-3 px-4">
                          <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                            c.is_free_control_plane
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20'
                              : 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30'
                          }`}>
                            {c.cluster_type}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono">{c.kubernetes_version || '-'}</td>
                        <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-400">{c.private_endpoint || '-'}</td>
                        <td className="py-3 px-4">{c.compartment_name || 'root'}</td>
                        <td className="py-3 px-4 text-right">
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                            {c.lifecycle_state}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {nodePools.length > 0 && (
              <div>
                <div className="px-5 py-2.5 bg-slate-50 dark:bg-slate-900/40 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  OKE Node Pools ({nodePools.length})
                </div>
                <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                  <thead className="bg-slate-100 dark:bg-[#12161C] text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider">
                    <tr>
                      <th className="py-3 px-4">Node Pool</th>
                      <th className="py-3 px-4">Shape</th>
                      <th className="py-3 px-4">Nós</th>
                      <th className="py-3 px-4">Recursos / Nó</th>
                      <th className="py-3 px-4">Versão</th>
                      <th className="py-3 px-4 text-right">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                    {nodePools.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{p.name}</td>
                        <td className="py-3 px-4 font-mono">{p.node_shape}</td>
                        <td className="py-3 px-4 font-mono font-bold">{p.node_count}</td>
                        <td className="py-3 px-4 font-mono">{p.ocpus_per_node} OCPUs / {p.memory_gb_per_node} GB</td>
                        <td className="py-3 px-4 font-mono">{p.kubernetes_version || '-'}</td>
                        <td className="py-3 px-4 text-right">
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                            {p.lifecycle_state}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div>
              <div className="px-5 py-2.5 bg-slate-50 dark:bg-slate-900/40 text-xs font-semibold text-slate-700 dark:text-slate-300">
                Container Registry (OCIR) — {ocirRepos.length} repositório(s) (Limite Always Free: 500 MB)
              </div>
              <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                <thead className="bg-slate-100 dark:bg-[#12161C] text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Repositório</th>
                    <th className="py-3 px-4">Visibilidade</th>
                    <th className="py-3 px-4">Imagens</th>
                    <th className="py-3 px-4">Tamanho</th>
                    <th className="py-3 px-4">Compartment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                  {ocirRepos.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-400 dark:text-slate-500">
                        Nenhum repositório OCIR provisionado (500 MB gratuitos disponíveis).
                      </td>
                    </tr>
                  ) : (
                    ocirRepos.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{r.display_name}</td>
                        <td className="py-3 px-4">{r.is_public ? 'Público' : 'Privado'}</td>
                        <td className="py-3 px-4 font-mono">{r.image_count}</td>
                        <td className="py-3 px-4 font-mono">{r.size_mb} MB</td>
                        <td className="py-3 px-4">{r.compartment_name || 'root'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 3. Storage: Volumes, Backups & Buckets */}
        {currentTab === 'volumes' && (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            <div>
              <div className="px-5 py-2.5 bg-slate-50 dark:bg-slate-900/40 flex justify-between items-center text-xs text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <span>Boot Volumes e Block Volumes ativos ({volumes.length})</span>
                <button
                  onClick={() => setFilterOrphanVolumes(!filterOrphanVolumes)}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium border ${
                    filterOrphanVolumes
                      ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/40'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Filter className="w-3 h-3" />
                  <span>Apenas Órfãos ({orphanVolumeCount})</span>
                </button>
              </div>

              <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                <thead className="bg-slate-100 dark:bg-[#12161C] text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Nome do Volume</th>
                    <th className="py-3 px-4">Tipo</th>
                    <th className="py-3 px-4">Tamanho</th>
                    <th className="py-3 px-4">Compartimento</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Instância</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-sans">
                  {filteredVolumes.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-400 dark:text-slate-500">
                        Nenhum volume ativo encontrado.
                      </td>
                    </tr>
                  ) : (
                    filteredVolumes.map((vol) => (
                      <tr key={vol.id} className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${vol.is_orphan ? 'bg-amber-500/[0.04]' : ''}`}>
                        <td className="py-3.5 px-4 font-medium text-slate-900 dark:text-white max-w-[200px] truncate" title={vol.display_name}>
                          {vol.display_name}
                          <div className="text-[10px] text-slate-400 dark:text-slate-500 font-mono truncate">{vol.id}</div>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className={`px-2 py-0.5 rounded text-[11px] font-medium uppercase ${
                            vol.volume_type === 'boot' ? 'bg-purple-500/10 text-purple-700 dark:text-purple-400 border border-purple-500/20' : 'bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20'
                          }`}>
                            {vol.volume_type}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-800 dark:text-slate-200">{vol.size_in_gbs} GB</td>
                        <td className="py-3.5 px-4 text-slate-600 dark:text-slate-400">{vol.compartment_name || 'root'}</td>
                        <td className="py-3.5 px-4">
                          {vol.is_orphan ? (
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                              Órfão
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                              Anexado
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400 max-w-[160px] truncate">
                          {vol.attached_instance_id ? vol.attached_instance_id.slice(-16) : '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div>
              <div className="px-5 py-2.5 bg-slate-50 dark:bg-slate-900/40 text-xs font-semibold text-slate-700 dark:text-slate-300">
                Object Storage Buckets ({buckets.length}) • Volume Backups ({volumeBackups.length} / 5)
              </div>
              <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                <thead className="bg-slate-100 dark:bg-[#12161C] text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Bucket / Backup</th>
                    <th className="py-3 px-4">Tipo / Tier</th>
                    <th className="py-3 px-4">Tamanho</th>
                    <th className="py-3 px-4">Objetos / Estado</th>
                    <th className="py-3 px-4">Compartimento</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                  {buckets.length === 0 && volumeBackups.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-400 dark:text-slate-500">
                        Nenhum bucket ou backup de volume encontrado.
                      </td>
                    </tr>
                  ) : (
                    <>
                      {buckets.map((bkt) => (
                        <tr key={`bkt-${bkt.name}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{bkt.name}</td>
                          <td className="py-3 px-4">Bucket ({bkt.storage_tier})</td>
                          <td className="py-3 px-4 font-mono">{bkt.approximate_size_gb} GB</td>
                          <td className="py-3 px-4 font-mono">{bkt.approximate_count} objetos</td>
                          <td className="py-3 px-4">{bkt.compartment_name || 'root'}</td>
                        </tr>
                      ))}
                      {volumeBackups.map((bkp) => (
                        <tr key={bkp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{bkp.display_name}</td>
                          <td className="py-3 px-4 uppercase">Backup ({bkp.backup_type})</td>
                          <td className="py-3 px-4 font-mono">{bkp.size_in_gbs} GB</td>
                          <td className="py-3 px-4">{bkp.lifecycle_state}</td>
                          <td className="py-3 px-4">{bkp.compartment_name || 'root'}</td>
                        </tr>
                      ))}
                    </>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 4. Rede, Gateways, Subnets, Bastions & IPSec */}
        {currentTab === 'vcns' && (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            <div>
              <div className="px-5 py-2.5 bg-slate-50 dark:bg-slate-900/40 text-xs font-semibold text-slate-700 dark:text-slate-300">
                VCNs ({vcns.length}) • Gateways IGW/NAT/SGW ({gateways.length}) • Subnets ({subnets.length}) • Bastions ({bastions.length}) • IPSec ({ipsecConns.length})
              </div>
              <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                <thead className="bg-slate-100 dark:bg-[#12161C] text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Recurso de Rede</th>
                    <th className="py-3 px-4">Tipo</th>
                    <th className="py-3 px-4">CIDR / Detalhes</th>
                    <th className="py-3 px-4">Compartimento</th>
                    <th className="py-3 px-4 text-right">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                  {netInfraTotal === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-400 dark:text-slate-500">
                        Nenhum recurso de rede encontrado.
                      </td>
                    </tr>
                  ) : (
                    <>
                      {vcns.map((v) => (
                        <tr key={v.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{v.display_name}</td>
                          <td className="py-3 px-4"><span className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 font-semibold">VCN</span></td>
                          <td className="py-3 px-4 font-mono text-cyan-600 dark:text-cyan-400">{v.cidr_block || '-'}</td>
                          <td className="py-3 px-4">{v.compartment_name || 'root'}</td>
                          <td className="py-3 px-4 text-right">{v.lifecycle_state}</td>
                        </tr>
                      ))}
                      {gateways.map((gw) => (
                        <tr key={gw.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{gw.display_name}</td>
                          <td className="py-3 px-4"><span className="px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-semibold">{gw.gateway_type} Gateway</span></td>
                          <td className="py-3 px-4 font-mono text-slate-500">Always Free ($0)</td>
                          <td className="py-3 px-4">{gw.compartment_name || 'root'}</td>
                          <td className="py-3 px-4 text-right">{gw.lifecycle_state}</td>
                        </tr>
                      ))}
                      {subnets.map((s) => (
                        <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{s.display_name}</td>
                          <td className="py-3 px-4">
                            <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold">
                              {s.prohibit_public_ip_on_vnic ? 'Subnet Privada' : 'Subnet Pública'}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono text-cyan-600 dark:text-cyan-400">{s.cidr_block || '-'}</td>
                          <td className="py-3 px-4">{s.compartment_name || 'root'}</td>
                          <td className="py-3 px-4 text-right">{s.lifecycle_state}</td>
                        </tr>
                      ))}
                      {bastions.map((b) => (
                        <tr key={b.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{b.name}</td>
                          <td className="py-3 px-4"><span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold">OCI Bastion</span></td>
                          <td className="py-3 px-4 font-mono">{b.bastion_type} {b.max_session_ttl_in_seconds ? `(TTL ${Math.round(b.max_session_ttl_in_seconds / 3600)}h)` : ''}</td>
                          <td className="py-3 px-4">{b.compartment_name || 'root'}</td>
                          <td className="py-3 px-4 text-right">{b.lifecycle_state}</td>
                        </tr>
                      ))}
                      {ipsecConns.map((c) => (
                        <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{c.display_name}</td>
                          <td className="py-3 px-4"><span className="px-2 py-0.5 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 font-semibold">IPSec VPN</span></td>
                          <td className="py-3 px-4 font-mono">Site-to-Site ($0)</td>
                          <td className="py-3 px-4">{c.compartment_name || 'root'}</td>
                          <td className="py-3 px-4 text-right">{c.lifecycle_state}</td>
                        </tr>
                      ))}
                    </>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 5. Public IPs Tab */}
        {currentTab === 'ips' && (
          <div>
            <div className="px-5 py-2.5 bg-slate-50 dark:bg-slate-900/40 flex flex-wrap justify-between items-center gap-2 text-xs text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                <span className="font-medium text-slate-800 dark:text-slate-300">IPs Públicos:</span>
                <span className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 text-[11px] font-medium">
                  Fixos Reservados: {reservedIpCount} / 1
                </span>
                <span className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-cyan-500/10 text-cyan-700 dark:text-cyan-400 border border-cyan-500/20 text-[11px] font-medium">
                  Efêmeros: {ephemeralIpCount}
                </span>
              </div>
              <button
                onClick={() => setFilterUnassignedIps(!filterUnassignedIps)}
                className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium border ${
                  filterUnassignedIps
                    ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-500/40'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                }`}
              >
                <Filter className="w-3 h-3" />
                <span>Apenas Não Vinculados ({unassignedIpCount})</span>
              </button>
            </div>

            <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
              <thead className="bg-slate-100 dark:bg-[#12161C] text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Endereço IP</th>
                  <th className="py-3 px-4">Tipo</th>
                  <th className="py-3 px-4">Nome</th>
                  <th className="py-3 px-4">Vínculo</th>
                  <th className="py-3 px-4">Entidade Associada</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-sans">
                {filteredIps.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400 dark:text-slate-500">
                      Nenhum IP público ativo encontrado.
                    </td>
                  </tr>
                ) : (
                  filteredIps.map((ip) => (
                    <tr key={ip.id} className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${ip.is_unassigned ? 'bg-rose-500/[0.04]' : ''}`}>
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-900 dark:text-white">{ip.ip_address}</td>
                      <td className="py-3.5 px-4">
                        <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          ip.lifetime === 'RESERVED'
                            ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20'
                            : 'bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20'
                        }`}>
                          {ip.lifetime === 'RESERVED' ? 'Fixo / Reservado' : 'Efêmero'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">{ip.display_name}</td>
                      <td className="py-3.5 px-4">
                        {ip.is_unassigned ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-500/15 text-rose-700 dark:text-rose-300">
                            <AlertTriangle className="w-3.5 h-3.5" /> Ocioso
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Vinculado
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500">
                        {ip.assigned_entity_id ? ip.assigned_entity_id.slice(-16) : '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* 6. Load Balancers Tab */}
        {currentTab === 'lbs' && (
          <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
            <thead className="bg-slate-100 dark:bg-[#12161C] text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Nome do Load Balancer</th>
                <th className="py-3 px-4">Tipo</th>
                <th className="py-3 px-4">Shape / Banda</th>
                <th className="py-3 px-4">Endereços IP</th>
                <th className="py-3 px-4">Conformidade $0</th>
                <th className="py-3 px-4 text-right">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-sans">
              {filteredLbs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400 dark:text-slate-500">
                    Nenhum Load Balancer ativo encontrado (limite gratuito: 1 Flexible LB de 10 Mbps + 1 NLB).
                  </td>
                </tr>
              ) : (
                filteredLbs.map((lb) => (
                  <tr key={lb.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3.5 px-4 font-medium text-slate-900 dark:text-white max-w-[220px] truncate">
                      {lb.display_name}
                      <div className="text-[10px] text-slate-400 font-mono truncate">{lb.id}</div>
                    </td>
                    <td className="py-3.5 px-4 uppercase">{lb.lb_type}</td>
                    <td className="py-3.5 px-4 font-mono">{lb.shape_name}{lb.bandwidth_mbps ? ` (${lb.bandwidth_mbps} Mbps)` : ''}</td>
                    <td className="py-3.5 px-4 font-mono">{lb.ip_addresses?.join(', ') || '-'}</td>
                    <td className="py-3.5 px-4">
                      {lb.is_free_tier_compliant !== false ? (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                          $0 Always Free
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-600 dark:text-rose-400">
                          Fora do Free Tier
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right">{lb.lifecycle_state}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {/* 7. Bancos de Dados (Autonomous + NoSQL + MySQL HeatWave) */}
        {currentTab === 'dbs' && (
          <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
            <thead className="bg-slate-100 dark:bg-[#12161C] text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Nome</th>
                <th className="py-3 px-4">Serviço</th>
                <th className="py-3 px-4">Detalhes / Workload</th>
                <th className="py-3 px-4">Armazenamento</th>
                <th className="py-3 px-4">Compartimento</th>
                <th className="py-3 px-4 text-right">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
              {dbsTotal === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400 dark:text-slate-500">
                    Nenhum banco provisionado (Disponíveis no Always Free: 2 Autonomous DBs, 3 tabelas NoSQL e 1 MySQL HeatWave).
                  </td>
                </tr>
              ) : (
                <>
                  {databases.map((db) => (
                    <tr key={db.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{db.display_name}</td>
                      <td className="py-3 px-4">Autonomous DB</td>
                      <td className="py-3 px-4 font-mono">{db.db_name} ({db.db_workload})</td>
                      <td className="py-3 px-4 font-mono">{db.data_storage_size_in_gbs} GB</td>
                      <td className="py-3 px-4">{db.compartment_name || 'root'}</td>
                      <td className="py-3 px-4 text-right">{db.lifecycle_state}</td>
                    </tr>
                  ))}
                  {nosqlTables.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{t.name}</td>
                      <td className="py-3 px-4">Oracle NoSQL</td>
                      <td className="py-3 px-4 font-mono">{t.max_read_units}R / {t.max_write_units}W</td>
                      <td className="py-3 px-4 font-mono">{t.max_storage_in_gbs} GB</td>
                      <td className="py-3 px-4">{t.compartment_name || 'root'}</td>
                      <td className="py-3 px-4 text-right">{t.lifecycle_state}</td>
                    </tr>
                  ))}
                  {mysqlSystems.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{m.display_name}</td>
                      <td className="py-3 px-4">MySQL HeatWave</td>
                      <td className="py-3 px-4 font-mono">{m.shape_name}</td>
                      <td className="py-3 px-4 font-mono">{m.data_storage_size_in_gbs} GB</td>
                      <td className="py-3 px-4">{m.compartment_name || 'root'}</td>
                      <td className="py-3 px-4 text-right">{m.lifecycle_state}</td>
                    </tr>
                  ))}
                </>
              )}
            </tbody>
          </table>
        )}

        {/* 8. Segurança & Serviços Extras (Vault, Secrets, Certificates, Alarms, ONS) */}
        {currentTab === 'security' && (
          <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
            <thead className="bg-slate-100 dark:bg-[#12161C] text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Nome</th>
                <th className="py-3 px-4">Serviço</th>
                <th className="py-3 px-4">Tipo / Detalhes</th>
                <th className="py-3 px-4">Compartimento</th>
                <th className="py-3 px-4 text-right">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
              {secTotal === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400 dark:text-slate-500">
                    Nenhum recurso de segurança/observabilidade provisionado (Disponíveis no Always Free: OCI Vault/150 Secrets, 5 CAs/150 Certs, Alarms e ONS Topics).
                  </td>
                </tr>
              ) : (
                <>
                  {vaults.map((v) => (
                    <tr key={v.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{v.display_name}</td>
                      <td className="py-3 px-4">OCI Vault</td>
                      <td className="py-3 px-4 font-mono">{v.vault_type}</td>
                      <td className="py-3 px-4">{v.compartment_name || 'root'}</td>
                      <td className="py-3 px-4 text-right">{v.lifecycle_state}</td>
                    </tr>
                  ))}
                  {secrets.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{s.secret_name}</td>
                      <td className="py-3 px-4">Vault Secret</td>
                      <td className="py-3 px-4 font-mono">KMS Secret</td>
                      <td className="py-3 px-4">{s.compartment_name || 'root'}</td>
                      <td className="py-3 px-4 text-right">{s.lifecycle_state}</td>
                    </tr>
                  ))}
                  {certificates.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{c.name}</td>
                      <td className="py-3 px-4">OCI Certificates</td>
                      <td className="py-3 px-4 uppercase">{c.resource_type}</td>
                      <td className="py-3 px-4">{c.compartment_name || 'root'}</td>
                      <td className="py-3 px-4 text-right">{c.lifecycle_state}</td>
                    </tr>
                  ))}
                  {alarms.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{a.display_name}</td>
                      <td className="py-3 px-4">Monitoring Alarm</td>
                      <td className="py-3 px-4 font-mono">{a.severity} ({a.is_enabled ? 'Ativo' : 'Pausado'})</td>
                      <td className="py-3 px-4">{a.compartment_name || 'root'}</td>
                      <td className="py-3 px-4 text-right">{a.lifecycle_state}</td>
                    </tr>
                  ))}
                  {topics.map((t) => (
                    <tr key={t.topic_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{t.name}</td>
                      <td className="py-3 px-4">ONS Notification Topic</td>
                      <td className="py-3 px-4 font-mono">Pub/Sub</td>
                      <td className="py-3 px-4">{t.compartment_name || 'root'}</td>
                      <td className="py-3 px-4 text-right">{t.lifecycle_state}</td>
                    </tr>
                  ))}
                </>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
