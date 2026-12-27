"use client";

export function VersionWarning({ onReset }: { onReset: () => void }) {
  return (
    <div className="border-b border-red-50/20 bg-red-50/10">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-red-50 sm:px-6">
        <p>
          The local database schema has been updated. Delete the local database
          and sync again.
        </p>
        <button
          type="button"
          onClick={onReset}
          className="shrink-0 rounded-lg bg-red-50 px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90"
        >
          Delete local data
        </button>
      </div>
    </div>
  );
}
