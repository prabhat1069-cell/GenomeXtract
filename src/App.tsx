import React from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Sidebar } from './components/layout/Sidebar';
import { TitleBar } from './components/layout/TitleBar';
import { StatusBar } from './components/layout/StatusBar';
import { DashboardPage } from './pages/DashboardPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { FastaManagerPage } from './pages/FastaManagerPage';
import { ChromosomeSplitterPage } from './pages/ChromosomeSplitterPage';
import { GenomeIndexingPage } from './pages/GenomeIndexingPage';
import { GenomeExplorerPage } from './pages/GenomeExplorerPage';
import { Gff3ExplorerPage } from './pages/Gff3ExplorerPage';
import { GeneExplorerPage } from './pages/GeneExplorerPage';
import { GeneStructureViewerPage } from './pages/GeneStructureViewerPage';
import { SequenceExtractionPage } from './pages/SequenceExtractionPage';
import { ResultsManagerPage } from './pages/ResultsManagerPage';
import { ProcessingJobsPage } from './pages/ProcessingJobsPage';
import { RuntimeManagerPage } from './pages/RuntimeManagerPage';
import { CloudBackupPage } from './pages/CloudBackupPage';
import { SettingsPage } from './pages/SettingsPage';
import { DocumentationPage } from './pages/DocumentationPage';
import { RStudioLinkPage } from './pages/RStudioLinkPage';

const MainRouter: React.FC = () => {
  const { activePage } = useApp();

  const renderPage = () => {
    switch (activePage) {
      case 'dashboard':
        return <DashboardPage />;
      case 'projects':
        return <ProjectsPage />;
      case 'rstudio':
        return <RStudioLinkPage />;
      case 'fasta-manager':
        return <FastaManagerPage />;
      case 'chromosome-splitter':
        return <ChromosomeSplitterPage />;
      case 'genome-indexing':
        return <GenomeIndexingPage />;
      case 'genome-explorer':
        return <GenomeExplorerPage />;
      case 'gff3-explorer':
        return <Gff3ExplorerPage />;
      case 'gene-explorer':
        return <GeneExplorerPage />;
      case 'gene-structure':
        return <GeneStructureViewerPage />;
      case 'sequence-extraction':
        return <SequenceExtractionPage />;
      case 'results-manager':
        return <ResultsManagerPage />;
      case 'processing-jobs':
        return <ProcessingJobsPage />;
      case 'runtime-manager':
        return <RuntimeManagerPage />;
      case 'cloud-backup':
        return <CloudBackupPage />;
      case 'settings':
        return <SettingsPage />;
      case 'documentation':
        return <DocumentationPage />;
      default:
        return <DashboardPage />;
    }
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-900 dark:text-slate-100">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TitleBar />
        <main className="flex-1 overflow-y-auto p-6">{renderPage()}</main>
        <StatusBar />
      </div>
    </div>
  );
};

export function App() {
  return (
    <AppProvider>
      <MainRouter />
    </AppProvider>
  );
}

export default App;

