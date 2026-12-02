import React, { useState } from 'react';
import { MessageSquare, MoreHorizontal, Plus, ReceiptText, Pencil } from 'lucide-react';
import { Client, DebtorRecord, StaffMember } from '../types/crm';
import { NewClientModal } from './NewClientModal';
import { Avatar, Badge, Button, ConfirmDialog, EmptyState, IconButton, Menu, PageHeader, Pagination, SearchInput, Segmented, Select, TableCard, Toolbar, formatINR, nameInitials } from './ui';
import { findDebtorForClient } from '../utils/debtors';

interface ClientDirectoryProps {
  clients: Client[];
  debtors?: DebtorRecord[];
  canViewFees?: boolean;
  staffList: StaffMember[];
  isAdmin?: boolean;
  entityTypes?: string[];
  onSelectClient: (clientId: string) => void;
  onOpenWhatsAppForClient: (client: Client) => void;
  onGenerateInvoice?: (client: Client) => void;
  onEditClient?: (client: Client) => void;
  onAddClient?: (newClient: Client) => Promise<void>;
  /** Administrators only: hide or restore a client. */
  onArchive?: (clientId: string, archived: boolean) => void;
  /** Administrators only: permanently delete a client with its tasks and returns. */
  onDelete?: (clientId: string) => void;
}

export const ClientDirectory: React.FC<ClientDirectoryProps> = ({
  clients,
  debtors = [],
  canViewFees = true,
  staffList,
  isAdmin = false,
  entityTypes = ['Private Limited', 'LLP', 'Partnership', 'Proprietorship', 'Individual'],
  onSelectClient,
  onOpenWhatsAppForClient,
  onGenerateInvoice,
  onEditClient,
  onAddClient,
  onArchive,
  onDelete,
}) => {
  const [search, setSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [isNewClientModalOpen, setIsNewClientModalOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Client | null>(null);
  const itemsPerPage = 12;

  // Auto-generate next sequential code without colliding with deleted/gap codes
  const maxCodeNum = clients.reduce((max, c) => {
    const m = /^C-(\d+)$/i.exec((c.clientCode || '').trim());
    return m ? Math.max(max, parseInt(m[1], 10)) : max;
  }, 0);
  const nextClientCode = `C-${String(maxCodeNum + 1).padStart(3, '0')}`;

  const filteredClients = clients.filter((c) => {
    const archived = c.status === 'Archived';
    if (typeFilter === 'archived' ? !archived : archived) return false;
    if (entityFilter !== 'all' && c.entityType !== entityFilter) return false;
    if (typeFilter === 'recurring' && !c.isRecurringGST) return false;
    if (typeFilter === 'itr-only' && c.isRecurringGST) return false;
    if (search) {
      const q = search.toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        c.tradeName.toLowerCase().includes(q) ||
        c.gstin.toLowerCase().includes(q) ||
        c.pan.toLowerCase().includes(q) ||
        c.clientCode.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const totalPages = Math.ceil(filteredClients.length / itemsPerPage) || 1;
  const paginatedClients = filteredClients.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  const getStaff = (id: string) => staffList.find((s) => s.id === id);

  const activeList = clients.filter((c) => c.status !== 'Archived');
  const archivedCount = clients.length - activeList.length;
  const recurringCount = activeList.filter((c) => c.isRecurringGST || c.isRecurringStatutory).length;
  const itrOnlyCount = activeList.filter((c) => !c.isRecurringGST && !c.isRecurringStatutory).length;

  return (
    <div className="space-y-4">
      <PageHeader
        section="clients" title="Clients"
        description={`${clients.length} companies, firms and individuals`}
        actions={
          isAdmin &&
          onAddClient && (
            <Button variant="primary" icon={Plus} onClick={() => setIsNewClientModalOpen(true)}>
              Add Client
            </Button>
          )
        }
      />

      <TableCard
        toolbar={
          <Toolbar className="justify-between">
            <Segmented
              size="sm"
              value={typeFilter}
              onChange={(v) => {
                setTypeFilter(v);
                setCurrentPage(1);
              }}
              options={[
                { value: 'all', label: 'All', count: activeList.length },
                { value: 'recurring', label: 'Monthly GST', count: recurringCount },
                { value: 'itr-only', label: 'Annual ITR only', count: itrOnlyCount },
                ...(onArchive && archivedCount > 0 ? [{ value: 'archived', label: 'Archived', count: archivedCount }] : []),
              ]}
            />
            <div className="flex items-center gap-2">
              <Select
                value={entityFilter}
                onChange={(e) => {
                  setEntityFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="h-7 text-xs w-auto"
              >
                <option value="all">All entities</option>
                {entityTypes.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </Select>
              <SearchInput
                placeholder="Name, GSTIN, PAN or city"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setCurrentPage(1);
                }}
                wrapperClassName="w-40 sm:w-56"
                className="h-7 text-xs"
              />
            </div>
          </Toolbar>
        }
        footer={
          <Pagination
            page={currentPage}
            totalPages={totalPages}
            totalItems={filteredClients.length}
            pageSize={itemsPerPage}
            onChange={setCurrentPage}
            noun="clients"
          />
        }
      >
        <table className="data-table">
          <thead>
            <tr>
              <th className="min-w-[240px]">Client</th>
              <th>Entity</th>
              <th>GSTIN / PAN</th>
              <th>Owner</th>
              <th>Work</th>
              <th className="text-right">Monthly fee</th>
              {canViewFees && <th className="text-right">Outstanding</th>}
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {paginatedClients.length === 0 && (
              <tr>
                <td colSpan={canViewFees ? 8 : 7} className="!h-auto">
                  <EmptyState title="No clients found" description="Try a different name, identifier or entity type." />
                </td>
              </tr>
            )}
            {paginatedClients.map((client) => {
              const staff = getStaff(client.assignedStaffId);
              const matchedDebtor = canViewFees ? findDebtorForClient(debtors, client) : undefined;
              const outstanding = matchedDebtor?.currentBalance ?? 0;
              return (
                <tr key={client.id}>
                  <td className="py-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar initials={nameInitials(client.name)} seed={client.name} size="md" className="rounded-lg" />
                      <div className="min-w-0">
                        <button
                          onClick={() => onSelectClient(client.id)}
                          className="block max-w-xs truncate text-left font-medium text-fg hover:underline underline-offset-2"
                        >
                          {client.tradeName}
                        </button>
                        <div className="flex items-center gap-1.5 text-xs text-fg-subtle mt-0.5 min-w-0">
                          <span className="ident text-2xs">{client.clientCode}</span>
                          <span className="text-fg-faint">·</span>
                          <span className="truncate">{client.name}</span>
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-2 whitespace-nowrap">
                    <div className="text-fg">{client.entityType}</div>
                    <div className="text-xs text-fg-subtle">{client.city}</div>
                  </td>
                  <td className="py-2 whitespace-nowrap">
                    <div className="ident text-fg">{client.gstin}</div>
                    <div className="ident text-fg-subtle">{client.pan}</div>
                  </td>
                  <td className="whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      {staff && <Avatar initials={staff.initials} seed={staff.name} size="xs" />}
                      <span className={staff ? 'text-fg' : 'text-fg-faint'}>{staff?.name || 'Unassigned'}</span>
                    </div>
                  </td>
                  <td>
                    <Badge tone={client.isRecurringGST ? 'info' : 'neutral'}>{client.isRecurringGST ? 'Monthly GST' : 'Annual ITR'}</Badge>
                  </td>
                  <td className="num text-right text-fg whitespace-nowrap">{formatINR(client.monthlyAuditFee)}</td>
                  {canViewFees && (
                    <td className="num text-right whitespace-nowrap">
                      {outstanding > 0 ? (
                        <span className="font-medium text-danger">{formatINR(outstanding)}</span>
                      ) : outstanding < 0 ? (
                        <span className="font-medium text-success">−{formatINR(Math.abs(outstanding))}</span>
                      ) : (
                        <span className="text-fg-faint">—</span>
                      )}
                    </td>
                  )}
                  <td className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      {onEditClient && (
                        <IconButton
                          icon={Pencil}
                          label="Edit client details"
                          size="sm"
                          onClick={() => onEditClient(client)}
                        />
                      )}
                      {onGenerateInvoice && (
                        <IconButton
                          icon={ReceiptText}
                          label="Generate Invoice"
                          size="sm"
                          onClick={() => onGenerateInvoice(client)}
                        />
                      )}
                      <IconButton icon={MessageSquare} label="Message on WhatsApp" size="sm" onClick={() => onOpenWhatsAppForClient(client)} />
                      <Button size="sm" onClick={() => onSelectClient(client.id)}>
                        View Account
                      </Button>
                      {(onArchive || onDelete || onGenerateInvoice || onEditClient) && (
                        <div className="relative">
                          <IconButton icon={MoreHorizontal} label={`More actions for ${client.tradeName}`} size="sm" onClick={() => setMenuFor(menuFor === client.id ? null : client.id)} />
                          <Menu
                            open={menuFor === client.id}
                            onClose={() => setMenuFor(null)}
                            align="right"
                            items={[
                              ...(onEditClient ? [{ value: 'edit', label: 'Edit client details…' }] : []),
                              ...(onGenerateInvoice ? [{ value: 'invoice', label: 'Generate invoice…' }] : []),
                              ...(onArchive ? [{ value: 'archive', label: client.status === 'Archived' ? 'Restore client' : 'Archive client' }] : []),
                              ...(onDelete ? [{ value: 'delete', label: 'Delete…', danger: true }] : []),
                            ]}
                            onSelect={(v) => {
                              if (v === 'edit') onEditClient?.(client);
                              if (v === 'invoice') onGenerateInvoice?.(client);
                              if (v === 'archive') onArchive?.(client.id, client.status !== 'Archived');
                              if (v === 'delete') setConfirmDelete(client);
                            }}
                          />
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableCard>

      <ConfirmDialog
        isOpen={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        title={`Delete ${confirmDelete?.tradeName ?? 'client'}?`}
        description="This permanently deletes the client together with its monthly tasks and ITR returns. Fee accounts in Debtors are kept. If the client has simply left, archive them instead."
        confirmLabel="Delete Client"
        danger
        onConfirm={() => confirmDelete && onDelete?.(confirmDelete.id)}
      />

      {isAdmin && onAddClient && (
        <NewClientModal
          isOpen={isNewClientModalOpen}
          onClose={() => setIsNewClientModalOpen(false)}
          staffList={staffList}
          entityTypes={entityTypes}
          nextClientCode={nextClientCode}
          onAddClient={onAddClient}
        />
      )}
    </div>
  );
};
