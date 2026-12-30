import { getProjectDocuments } from "../../../../actions/documents";
import DocumentsScreen from "./DocumentsScreen";

/** The project's "Documents" tab: PDFs shared with its client. */
export default async function ProjectDocumentsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { documents, canManage } = await getProjectDocuments(id);

  return (
    <DocumentsScreen
      projectId={id}
      documents={documents}
      canManage={canManage}
    />
  );
}
