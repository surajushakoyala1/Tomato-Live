import { useQuery } from '@tanstack/react-query';
import { Server, Database, Zap, ExternalLink, Settings } from 'lucide-react';
import { API_BASE_URL } from '../../constants';
import { healthService } from '../../services/healthService';
import { Card, CardBody, CardHeader } from '../../components/common/Card';
import { StatusBadge } from '../../components/common/StatusBadge';

export function SettingsPage() {
  const { data: health, isLoading, isError } = useQuery({
    queryKey: ['backend-health'],
    queryFn: ({ signal }) => healthService.getHealth({ signal }),
    refetchInterval: 15_000,
  });

  const services = health?.payload?.services;

  return (
    <div className="space-y-6">
      <div>
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-tomato-600">
          <Settings className="h-3.5 w-3.5" /> Configuration
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          System Settings
        </h1>
        <p className="mt-1 text-sm text-ink-500">
          Environment configuration and live backend dependency diagnostics.
        </p>
      </div>

      <Card>
        <CardHeader
          title="API Connection"
          subtitle="Configured via VITE_API_BASE_URL (no secrets stored in frontend)."
        />
        <CardBody className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-cream-200 bg-cream-50/80 p-4">
            <div className="min-w-0">
              <p className="text-xs font-medium text-ink-500">Backend Base URL</p>
              <p className="mt-0.5 break-all font-mono text-sm font-semibold text-ink-900">
                {API_BASE_URL}
              </p>
            </div>
            <a
              href={`${API_BASE_URL}/docs/`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-cream-200 bg-white px-3.5 py-2 text-xs font-semibold text-ink-800 shadow-card transition hover:border-tomato-300 hover:text-tomato-600"
            >
              Open Swagger Docs <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-cream-200 bg-cream-50/40 p-4">
              <div className="flex items-center justify-between">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-ink-600 shadow-sm">
                  <Server className="h-4 w-4" />
                </div>
                <StatusBadge
                  status={isLoading ? 'PENDING' : isError ? 'DOWN' : services?.application?.status}
                  dot
                />
              </div>
              <p className="mt-3 font-display text-sm font-bold text-ink-900">Express API</p>
              <p className="text-xs text-ink-500">
                Env: {health?.payload?.environment || 'unknown'}
              </p>
            </div>

            <div className="rounded-2xl border border-cream-200 bg-cream-50/40 p-4">
              <div className="flex items-center justify-between">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-emerald-600 shadow-sm">
                  <Database className="h-4 w-4" />
                </div>
                <StatusBadge
                  status={isLoading ? 'PENDING' : isError ? 'DOWN' : services?.mongodb?.status}
                  dot
                />
              </div>
              <p className="mt-3 font-display text-sm font-bold text-ink-900">MongoDB Atlas</p>
              <p className="text-xs text-ink-500">
                Latency: {services?.mongodb?.latencyMs ?? '—'} ms
              </p>
            </div>

            <div className="rounded-2xl border border-cream-200 bg-cream-50/40 p-4">
              <div className="flex items-center justify-between">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-tomato-600 shadow-sm">
                  <Zap className="h-4 w-4" />
                </div>
                <StatusBadge
                  status={isLoading ? 'PENDING' : isError ? 'DOWN' : services?.redis?.status}
                  dot
                />
              </div>
              <p className="mt-3 font-display text-sm font-bold text-ink-900">Redis Cloud</p>
              <p className="text-xs text-ink-500">
                Latency: {services?.redis?.latencyMs ?? '—'} ms
              </p>
            </div>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
