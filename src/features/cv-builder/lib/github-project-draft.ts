import type { GitHubRepositorySource } from "@/features/cv-builder/lib/github-repository-adapter";

export interface GitHubProjectDraft {
  name: string;
  technologies: string;
  description: string;
}

// Chỉ điền tên lấy từ metadata; công nghệ và đóng góp cá nhân luôn bắt đầu rỗng.
export function createGitHubProjectDraft(
  repository: GitHubRepositorySource,
): GitHubProjectDraft {
  return {
    name: repository.name,
    technologies: "",
    description: "",
  };
}

// Chuẩn hóa các trường CV và yêu cầu mô tả do người dùng viết cùng xác nhận rõ ràng.
export function validateConfirmedGitHubProjectDraft(
  draft: GitHubProjectDraft,
  contributionConfirmed: boolean,
): GitHubProjectDraft | null {
  const normalizedDraft = {
    name: draft.name.trim(),
    technologies: draft.technologies.trim(),
    description: draft.description.trim(),
  };

  if (!contributionConfirmed || !normalizedDraft.name || !normalizedDraft.description) {
    return null;
  }
  return normalizedDraft;
}

// Cấp quyền commit tối đa một lần để double click không thêm trùng project.
export function createGitHubProjectAppendGuard(): () => boolean {
  let hasCommitted = false;
  return () => {
    if (hasCommitted) {
      return false;
    }
    hasCommitted = true;
    return true;
  };
}
