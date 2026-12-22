import { History } from 'lucide-react';
import ProjectPicker from '@/components/projects/ProjectPicker';

/** Sidebar "Regression Intelligence" entry: pick a project to open its regression analysis. */
export default function GlobalRegressionPage() {
  return (
    <ProjectPicker
      title="Regression Intelligence"
      description="Select a project to analyse risk and pick its regression suite."
      emptyHint="Create a project first to analyse regressions."
      emptyIcon={History}
      to={(id) => `/projects/${id}/regression`}
      linkLabel="Analyse Regression"
    />
  );
}
