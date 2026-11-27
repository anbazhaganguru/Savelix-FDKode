import React from 'react';
import { ArrowRightLeft, CheckCircle2, Server, Key, Lock } from 'lucide-react';
import { Card } from '../../components/ui/Card.js';
import { Badge } from '../../components/ui/Badge.js';

export const MonitoringShellPage: React.FC = () => {
  return (
    <div className="space-y-6 sm:space-y-8 animate-fadeIn">
      {/* Header */}
      <div>
        <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
          External Coordination Service (M2M)
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          Machine-to-machine service contract and synchronization status for the mobile coordination team.
        </p>
      </div>

      {/* Integration Status Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card variant="elevated" hover className="border-slate-200/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">M2M Service Role</span>
            <Badge variant="primary" dot>Active</Badge>
          </div>
          <div className="mt-3.5 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-savelix-lavender text-savelix-purple flex items-center justify-center">
              <Key className="w-4 h-4" />
            </div>
            <span className="font-mono text-sm font-bold text-slate-900">monitoring_service</span>
          </div>
          <p className="mt-2.5 text-xs text-slate-500 leading-relaxed font-medium">
            Authenticated via SHA-256 hashed API Key (<code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">X-API-Key</code>).
          </p>
        </Card>

        <Card variant="elevated" hover className="border-slate-200/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Sync Mechanism</span>
            <Badge variant="success" dot>Bidirectional</Badge>
          </div>
          <div className="mt-3.5 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <ArrowRightLeft className="w-4 h-4" />
            </div>
            <span className="text-sm font-bold text-slate-900">Atomic Event History</span>
          </div>
          <p className="mt-2.5 text-xs text-slate-500 leading-relaxed font-medium">
            Status transitions update canonical lead records with optimistic locking.
          </p>
        </Card>

        <Card variant="elevated" hover className="border-slate-200/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Contract Version</span>
            <Badge variant="info" dot>v1.0.0</Badge>
          </div>
          <div className="mt-3.5 flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Server className="w-4 h-4" />
            </div>
            <span className="text-sm font-bold text-slate-900">/api/v1/monitoring</span>
          </div>
          <p className="mt-2.5 text-xs text-slate-500 leading-relaxed font-medium">
            Strict scope limit: read permitted fields, update permitted status transitions.
          </p>
        </Card>
      </div>

      {/* Service Contract Specification */}
      <Card variant="elevated" className="border-slate-200/90">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">Endpoints & Allowed Transitions</h3>
            <p className="text-xs text-slate-500 mt-0.5">Enforced under secure service integration protocols</p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-emerald-800 bg-emerald-50 px-3 py-1 rounded-full font-bold border border-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            Verified & Enforced
          </span>
        </div>

        <div className="mt-5 space-y-4">
          <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-2 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="font-mono text-xs font-bold text-slate-800 bg-white px-3 py-1 rounded-lg border border-slate-200 shadow-2xs">
                GET /api/v1/monitoring/leads
              </span>
              <span className="text-xs font-semibold text-slate-500">
                Poll for triage queues & transitions
              </span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Returns scoped lead entries with canonical statuses, phone queries, and transition histories. Clinical notes remain strictly encrypted.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-2 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="font-mono text-xs font-bold text-slate-800 bg-white px-3 py-1 rounded-lg border border-slate-200 shadow-2xs">
                PATCH /api/v1/monitoring/leads/:id/status
              </span>
              <span className="text-xs font-semibold text-slate-500">
                Atomic state transition with optimistic lock
              </span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Accepts <code className="font-mono text-xs bg-white px-1.5 py-0.5 rounded border border-slate-200">version</code> and target status. Enforces valid state transitions and writes actor <code className="font-mono text-xs bg-white px-1.5 py-0.5 rounded border border-slate-200">monitoring_app</code> to the immutable history ledger.
            </p>
          </div>
        </div>
      </Card>

      {/* Security Architecture Box */}
      <Card variant="muted" className="border-savelix-border/70">
        <div className="flex items-start gap-3">
          <div className="w-8 h-8 rounded-xl bg-savelix-lavender text-savelix-purple flex items-center justify-center flex-shrink-0 mt-0.5">
            <Lock className="w-4 h-4" />
          </div>
          <div className="text-xs text-savelix-plum leading-relaxed">
            <p className="font-bold text-slate-900 text-sm">Security Isolation Guarantee</p>
            <p className="mt-1 text-slate-600">
              M2M service accounts use dedicated API keys with PBKDF2/SHA-256 validation. Service tokens cannot access CRM admin routes, reset passwords, or decrypt patient clinical notes. All operations are logged to the immutable database audit trail.
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
};

export default MonitoringShellPage;
