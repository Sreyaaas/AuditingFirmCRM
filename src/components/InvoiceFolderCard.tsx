import React, { useEffect, useState } from 'react';
import { FolderDown } from 'lucide-react';
import { Button, Card, CardHeader } from './ui';
import { allowInvoiceFolder, chooseInvoiceFolder, folderSavingSupported, forgetInvoiceFolder, getInvoiceFolder } from '../utils/invoiceFolder';

const STEPS = [
  'Open the CRM in Chrome or Edge on the office computer. Phones, Firefox and Safari cannot save to a folder.',
  'Press Choose Folder and pick or create one, for example Documents, then Invoices. Choose "Allow" or "Save changes" when the browser asks.',
  'Make invoices as usual. When you save one, its PDF is put in the folder. Saving the same invoice again replaces its PDF.',
  'For a second copy that is safe if the computer fails, choose a folder inside OneDrive or Google Drive on this computer. It then uploads by itself.',
  'For invoices made earlier, open Invoices, tick them and press Export PDF.',
];

/** Settings → Backup & Import: keeps a PDF of each saved invoice in a folder on this computer. */
export const InvoiceFolderCard: React.FC = () => {
  const supported = folderSavingSupported();
  const [folder, setFolder] = useState<FileSystemDirectoryHandle | null>(null);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    void getInvoiceFolder().then(setFolder);
  }, []);

  const choose = async () => {
    setNote(null);
    try {
      const chosen = await chooseInvoiceFolder();
      if (!chosen) return;
      setFolder(chosen);
      const allowed = await allowInvoiceFolder(chosen);
      setNote(allowed ? { text: `New invoices will also be saved in "${chosen.name}".` } : { text: 'The browser was not allowed to save there. Choose the folder again and allow it.', error: true });
    } catch (e: any) {
      setNote({ text: `This folder cannot be used: ${e?.message || 'choose another one'}`, error: true });
    }
  };

  const stop = async () => {
    try {
      await forgetInvoiceFolder();
      setFolder(null);
      setNote({ text: 'Invoices are no longer saved on this computer. The PDFs already there were kept.' });
    } catch {
      setNote({ text: 'This could not be changed. Try again.', error: true });
    }
  };

  return (
    <Card>
      <CardHeader title="Invoice copies" description="A PDF of each saved invoice, in a folder on this computer" />
      <div className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-fg">
            {!supported ? 'This browser cannot save to a folder. Open the CRM in Chrome or Edge on a computer.' : folder ? <>Saving in <span className="font-medium">{folder.name}</span></> : 'No folder chosen on this computer'}
          </p>
          {supported && (
            <div className="flex items-center gap-2">
              {folder && (
                <Button variant="ghost" onClick={stop}>
                  Stop Saving
                </Button>
              )}
              <Button variant={folder ? 'secondary' : 'primary'} icon={FolderDown} onClick={choose}>
                {folder ? 'Change Folder' : 'Choose Folder'}
              </Button>
            </div>
          )}
        </div>
        {note && (
          <p role="status" className={note.error ? 'text-sm text-danger' : 'text-sm text-success'}>
            {note.text}
          </p>
        )}
        <div className="border-t border-line pt-4">
          <h4 className="text-sm font-medium text-fg">How to set it up</h4>
          <ol className="mt-2 space-y-1.5 list-decimal pl-5 text-sm text-fg-muted">
            {STEPS.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <p className="mt-3 text-xs text-fg-subtle">Only administrators see this, and it is set separately on each computer. Anyone who uses the computer can open the PDFs in the folder. The invoices themselves always stay in the CRM.</p>
        </div>
      </div>
    </Card>
  );
};
