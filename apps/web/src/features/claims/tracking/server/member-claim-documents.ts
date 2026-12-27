import type { ClaimTrackingDocument } from '../types';

interface MemberClaimDocumentSource {
  id: string;
  name: string;
  category: string;
  createdAt: Date | null;
  uploadedBy: string | null;
  fileType: string;
  fileSize: number;
}

export function mapMemberClaimDocuments(
  documents: MemberClaimDocumentSource[],
  viewerId: string
): ClaimTrackingDocument[] {
  return documents.map(document => ({
    id: document.id,
    name: document.name,
    category: document.category,
    createdAt: document.createdAt ?? new Date(),
    storedAt: document.createdAt,
    sentByViewer: document.uploadedBy === viewerId,
    fileType: document.fileType,
    fileSize: document.fileSize,
  }));
}
