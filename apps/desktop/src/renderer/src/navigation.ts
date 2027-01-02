import { registry, discover, type Feature } from '@saree/api-contracts/knowledge'
import { managesUsers, type UserAccess } from '@saree/api-contracts/devices'
import {
  LayoutDashboard,
  BookUser,
  ShoppingBag,
  Warehouse,
  Handshake,
  Waypoints,
  Grid3X3,
  Layers,
  BadgeIndianRupee,
  Landmark,
  ChartPie,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react'

type Group = [label: string, pages: string[]]
type Module = [title: string, icon: LucideIcon, alias: string, ...groups: Group[]]
export const managementPages = [
  'User Management',
  'Access & Permissions',
  'Role Templates',
  'Sessions & Devices',
  'Activity Logs',
]
import { personalPages, companyPages, tamil } from './settings-nav'
const modules: Module[] = [
  [
    'Home',
    LayoutDashboard,
    'முகப்பு',
    ['Overview', ['Owner Dashboard', 'Workspace', 'Alerts', 'Recent Activity']],
  ],
  ['Masters', BookUser, 'பட்டியல்கள்', ['Masters', ['Ledgers', 'Designs', 'Looms', 'Colours']]],
  [
    'Purchase',
    ShoppingBag,
    'கொள்முதல்',
    ['Purchase', ['Purchase Orders', 'Goods Received', 'Purchase Returns']],
  ],
  ['Inventory', Warehouse, 'சரக்கு', ['Inventory', ['Godown Stock', 'Stock Transfer']]],
  [
    'Job Work',
    Handshake,
    'வேலை',
    [
      'Yarn and warp',
      ['Order to Dyer', 'Receive from Dyer', 'Order to Roller', 'Receive from Roller'],
    ],
  ],
  ['Warping', Waypoints, 'பாவு', ['Warping', ['Warp Orders', 'Warp Received']]],
  [
    'Weaving',
    Grid3X3,
    'நெசவு',
    [
      'Weaver operations',
      [
        'Fabric Received',
        'Warp Issued to Weaver',
        'Yarn Issued',
        'Weaver Ledger',
        'Weaver Payment',
        'Page Closing',
      ],
    ],
  ],
  [
    'Stock',
    Layers,
    'இருப்பு',
    ['Stock', ['Fabric Stock', 'Yarn Stock', 'Warp Stock', 'Bobbin Stock']],
  ],
  ['Sales', BadgeIndianRupee, 'விற்பனை', ['Sales', ['Sales Orders', 'Invoices']]],
  ['Accounts', Landmark, 'கணக்குகள்', ['Accounts', ['Vouchers', 'Day Book']]],
  ['Reports', ChartPie, 'அறிக்கைகள்', ['Reports', ['Production Report', 'Weaver Balance List']]],
  [
    'Settings',
    SlidersHorizontal,
    'அமைப்புகள்',
    ['Personal', personalPages],
    ['Company', companyPages],
    ['People & access', managementPages],
  ],
]
const slug = (s: string) => s.toLowerCase().replaceAll('&', 'and').replaceAll(' ', '-')
const grants: Record<string, string> = {
  'Owner Dashboard': 'COMPANY_OWNER',
  Workspace: 'member',
  'Company Profile': 'profile.read',
  'Branch Management': 'branches.read',
  'Business Preferences': 'preferences.read',
  'User Management': 'employees.read',
  'Access & Permissions': 'roles.manage',
  'Role Templates': 'roles.manage',
  'Sessions & Devices': 'employees.read',
  'Activity Logs': 'COMPANY_OWNER',
  ...Object.fromEntries(personalPages.map((name) => [name, 'member'])),
  Alerts: 'member',
  'Recent Activity': 'member',
}
const sections = modules.map(([label, icon, alias, ...groups]) => ({
  label,
  icon,
  groups: groups.map(([title, names]) => ({
    title,
    pages: registry(
      names.map((name) => ({
        version: 1,
        id: slug(label) + '.' + slug(name),
        title: name,
        route: '/' + slug(label) + '/' + slug(name),
        aliases: { en: [label, name], ta: [alias, ...(tamil[name] ? [tamil[name]] : [])] },
        permission: grants[name] ?? 'COMPANY_OWNER',
        help: tamil[name]
          ? 'docs/COMPANY_SETTINGS.md'
          : managementPages.includes(name)
            ? 'docs/USER_MANAGEMENT.md'
            : 'docs/DESIGN_SYSTEM.md',
        actions: (name === 'User Management'
          ? ['employees.create', 'employees.update']
          : name === 'Sessions & Devices'
            ? ['employees.update']
            : grants[name] === 'roles.manage'
              ? ['roles.manage']
              : []
        ).map((permission) => ({ id: permission, permission, freshMfa: false })),
        errors: ['RESTRICTED'],
        steps: ['Open ' + label, 'Select ' + name],
        availability: !!tamil[name] || managementPages.includes(name) ? 'enabled' : 'controlled',
      })),
    ),
  })),
}))
export function navigation(user: UserAccess) {
  const owner = user.roles.includes('COMPANY_OWNER')
  const allowed = (item: Feature) =>
    user.branches.some((b) => b.id === user.branchId) &&
    (!companyPages.includes(item.title) || owner || user.roles.includes('COMPANY_ADMIN')) &&
    (!managementPages.includes(item.title) || managesUsers(user)) &&
    (item.permission === 'member'
      ? item.title !== 'Workspace' || !owner
      : item.permission === 'COMPANY_OWNER'
        ? owner
        : owner || user.permissions.includes(item.permission))
  const visible = sections
    .map((section) => ({
      ...section,
      groups: section.groups
        .map((g) => ({ ...g, pages: g.pages.filter(allowed) }))
        .filter((g) => g.pages.length),
    }))
    .filter((s) => s.groups.length)
  const pages = visible.flatMap((section) => section.groups.flatMap((g) => g.pages))
  const resolve = (route: string) => pages.find((p) => p.route === route)
  return {
    visible,
    resolve,
    search: (query: string) => discover(query, allowed, pages).slice(0, 8),
  }
}
