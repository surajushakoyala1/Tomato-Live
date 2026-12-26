import { useQuery } from '@tanstack/react-query';
import { Server, Database, Zap, ExternalLink } from 'lucide-react';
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
        <h1 className="text-2xl font-bold text-slate-900">System Settings</h1>
        <p className="text-sm text-slate-500">
          Environment configuration and live backend dependency diagnostics.
        </p>
      </div>

      <Card>
        <CardHeader
          title="API Connection"
          subtitle="Configured via VITE_API_BASE_URL (no secrets stored in frontend)."
        />
        <CardBody className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-4 ring-1 ring-slate-200">
            <div>
              <p className="text-xs font-medium text-slate-500">Backend Base URL</p>
              <p className="font-mono text-sm font-semibold text-slate-900">{API_BASE_URL}</p>
            </div>
            <a
              href={`${API_BASE_URL}/docs/`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Open Swagger Docs <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between">
                <Server className="h-4 w-4 text-slate-500" />
                <StatusBadge
                  status={isLoading ? 'PENDING' : isError ? 'DOWN' : services?.application?.status}
                  dot
                />
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-900">Express API</p>
              <p className="text-xs text-slate-500">
                Env: {health?.payload?.environment || 'unknown'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between">
                <Database className="h-4 w-4 text-slate-500" />
                <StatusBadge
                  status={isLoading ? 'PENDING' : isError ? 'DOWN' : services?.mongodb?.status}
                  dot
                />
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-900">MongoDB Atlas</p>
              <p className="text-xs text-slate-500">
                Latency: {services?.mongodb?.latencyMs ?? '—'} ms
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between">
                <Zap className="h-4 w-4 text-slate-500" />
                <StatusBadge
                  status={isLoading ? 'PENDING' : isError ? 'DOWN' : services?.redis?.status}
                  dot
                />
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-900">Redis Cloud</p>
              <p className="text-xs text-slate-500">
                Latency: {services?.redis?.latencyMs ?? '—'} ms
              </p>
            </div>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
