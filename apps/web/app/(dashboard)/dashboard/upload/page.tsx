import { ArchivalStorageHint } from '@/components/dashboard/ArchivalStorageHint';
import { UploadZone } from '@/components/dashboard/upload-zone';

export default function UploadPage() {
    return (
        <div className="mx-auto max-w-4xl space-y-8">
            <div>
                <h1 className="text-2xl font-bold">Upload Files</h1>
                <p className="text-muted-foreground">
                    Add files to your deep storage archive{' '}
                    <ArchivalStorageHint />
                </p>
            </div>

            <UploadZone />
        </div>
    );
}
