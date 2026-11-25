import React from 'react';
import { ShieldCheck, ArrowRightLeft, CheckCircle2, Server, Key } from 'lucide-react';
import { Card } from '../../components/ui/Card.js';
import { Badge } from '../../components/ui/Badge.js';

export const MonitoringShellPage: React.FC = () => {
  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-xl font-bold text-slate-900">Leads Monitoring M2M Service</h2>
        <p className="text-xs text-slate-500 mt-1">
          Machine-to-machine service contract and synchronization status for the external Leads Monitoring app.
        </p>
      </div>

      {/* Integration Status Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">M2M Service Role</span>
            <Badge variant="primary">Active</Badge>
          </div>
          <div className="mt-3 flex items-center gap-2.5">
            <Key className="w-5 h-5 text-savelix-purple" />
            <span className="font-mono text-sm font-bold text-slate-900">monitoring_service</span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Authenticated via SHA-256 hashed API Key (<code className="font-mono text-xs">X-API-Key</code>).
          </p>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Sync Mechanism</span>
            <Badge variant="success">Bidirectional</Badge>
          </div>
          <div className="mt-3 flex items-center gap-2.5">
            <ArrowRightLeft className="w-5 h-5 text-emerald-600" />
            <span className="text-sm font-bold text-slate-900">Atomic Event History</span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Status transitions update canonical lead records with optimistic locking.
          </p>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Contract Version</span>
            <Badge variant="info">v1.0.0</Badge>
          </div>
          <div className="mt-3 flex items-center gap-2.5">
            <Server className="w-5 h-5 text-blue-600" />
            <span className="text-sm font-bold text-slate-900">/api/v1/monitoring</span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Strict scope limit: read permitted fields, update permitted status transitions.
          </p>
        </Card>
      </div>

      {/* Service Contract Specification */}
      <Card>
        <div className="flex items-center justify-between pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900">Endpoints & Allowed Transitions</h3>
            <p className="text-xs text-slate-500 mt-0.5">Established under Phase 2B verified backend contracts</p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full font-medium border border-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            Verified & Enforced
          </span>
        </div>

        <div className="mt-4 space-y-4">
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-bold text-slate-800 bg-white px-2.5 py-1 rounded border border-slate-200">
                GET /api/v1/monitoring/leads
              </span>
              <span className="text-xs text-slate-500 font-medium">Cursor & Timestamp Pagination</span>
            </div>
            <p className="mt-2 text-xs text-slate-600">
              Permits the monitoring application to fetch permitted lead records with strict phone masking or authorized decryption, bounded page sizes, and last sync filtering.
            </p>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-bold text-slate-800 bg-white px-2.5 py-1 rounded border border-slate-200">
                PATCH /api/v1/monitoring/leads/:id/status
              </span>
              <span className="text-xs text-slate-500 font-medium">Optimistic Lock & Atomic Write</span>
            </div>
            <p className="mt-2 text-xs text-slate-600">
              Validates state transitions against the canonical matrix (<code className="text-xs font-mono">new &rarr; contacted</code>, <code className="text-xs font-mono">contacted &rarr; follow_up</code>, etc.). Automatically appends an immutable entry to <code className="text-xs font-mono">lead_status_history</code>.
            </p>
          </div>
        </div>
      </Card>

      {/* Integration Notice */}
      <div className="bg-savelix-lilac border border-savelix-lavender rounded-xl p-4 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-savelix-purple flex-shrink-0 mt-0.5" />
        <div className="text-xs text-savelix-plum leading-relaxed">
          <p className="font-semibold text-slate-900">Phase 5 Integration Boundary</p>
          <p className="mt-0.5 text-slate-600">
            Per the Master Charter (AGENTS.md Section 6), final end-to-end integration with the partner Leads Monitoring repository will take place in Phase 5 upon access coordination. The backend contracts and CRM monitoring shells are fully scaffolded and verified.
          </p>
        </div>
      </div>
    </div>
  );
};
