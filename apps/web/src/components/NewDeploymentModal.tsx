import React, { useEffect, useState } from 'react';
import { Rocket, X } from 'lucide-react';
import { apiFetch, type DeploymentRow, type ProjectRow } from '../lib/api';

interface NewDeploymentModalProps {
  onClose: () => void;
  onQueued: (deployment: DeploymentRow, domain: string) => void;
  onCreateProjectInstead: () => void;
}

export const NewDeploymentModal: React.FC<NewDeploymentModalProps> = ({
  onClose,
  onQueued,
  onCreateProjectInstead,
}) => {
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [branchOverride, setBranchOverride] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const list = await apiFetch<ProjectRow[]>('/projects');
        const connected = list.filter((p) => Boolean(p.repoUrl));
        setProjects(connected);
        if (connected[0]) {
          setSelectedId(connected[0].id);
          setBranchOverride(connected[0].branch);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load projects');
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);

  const selectedProject = projects.find((p) => p.id === selectedId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject) return;
    setSubmitting(true);
    setError(null);
    try {
      const dep = await apiFetch<DeploymentRow>(`/projects/${selectedProject.id}/deploy`, {
        method: 'POST',
        body: JSON.stringify({
          branch: branchOverride.trim() || selectedProject.branch,
        }),
      });
      onQueued(dep, selectedProject.domain);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to queue deployment');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="dm-card w-full max-w-md p-6">
        <div className="mb-5 flex items-center justify-between border-b border-[#26262B] pb-4">
          <div className="flex items-center gap-2.5">
            <Rocket className="h-4 w-4 text-[#2563EB]" />
            <h2 className="font-display text-[18px] font-semibold text-[#F4F4F5]">
              New Deployment
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-[#A1A1AA] hover:bg-[#222226] hover:text-[#F4F4F5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-[#F87171]/30 bg-[#F87171]/10 px-3 py-2 text-[13px] text-[#F87171]">
            {error}
          </div>
        )}

        {loading ? (
          <div className="space-y-3 py-4">
            <div className="h-9 animate-pulse rounded-lg bg-[#222226]" />
            <div className="h-9 animate-pulse rounded-lg bg-[#222226]" />
          </div>
        ) : projects.length === 0 ? (
          <div className="space-y-4 py-2 text-[13px] text-[#A1A1AA]">
            <p>
              No domains are connected to a Git repository yet. Connect a domain first to run a
              deployment.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="dm-btn-secondary px-4 py-2 text-[13px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onCreateProjectInstead}
                className="dm-btn-primary px-4 py-2 text-[13px]"
              >
                Connect Domain
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="new-deploy-project"
                className="mb-1.5 block text-[13px] font-medium text-[#A1A1AA]"
              >
                Target Project / Domain
              </label>
              <select
                id="new-deploy-project"
                name="projectId"
                value={selectedId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedId(id);
                  const found = projects.find((p) => p.id === id);
                  if (found) setBranchOverride(found.branch);
                }}
                className="dm-input w-full px-3 py-2 text-[13px]"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.domain} ({p.stackType})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="new-deploy-branch"
                className="mb-1.5 block text-[13px] font-medium text-[#A1A1AA]"
              >
                Git Branch
              </label>
              <input
                id="new-deploy-branch"
                name="branch"
                value={branchOverride}
                onChange={(e) => setBranchOverride(e.target.value)}
                placeholder="main"
                className="dm-input w-full px-3 py-2 font-mono text-[12px]"
              />
            </div>

            <div className="flex justify-end gap-2 border-t border-[#26262B] pt-4">
              <button
                type="button"
                onClick={onClose}
                className="dm-btn-secondary px-4 py-2 text-[13px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="dm-btn-primary inline-flex items-center gap-2 px-4 py-2 text-[13px]"
              >
                <Rocket className="h-4 w-4" />
                {submitting ? 'Queueing...' : 'Deploy Now'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
