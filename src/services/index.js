import { AuthService } from './authService';
import { ArtisanService } from './artisanService';
import { JobService } from './jobService';
import { PaymentService } from './paymentService';
import { AdminService } from './adminService';
import { ChatService } from './chatService';
import { ProformaService } from './proformaService';
import { AnalyticsService, NotificationService } from './analyticsService';
import { DisputeService } from './disputeService';
import { EarningsService } from './earningsService';
import { GrowthService } from './growthService';
import { SchedulingService } from './schedulingService';
import { QuoteService } from './quoteService';
import { WalletService } from './walletService';
import { CatalogueService } from './catalogueService';
import { PublicProfileService } from './publicProfileService';
import { TrustService } from './trustService';
import { SafetyService } from './safetyService';
import { SupportService } from './supportService';
import { ProService } from './proService';
import { OrganizationService } from './organizationService';
import { MaterialsService } from './materialsService';
import { GuaranteeService } from './guaranteeService';
import { JobHelperService } from './jobHelperService';
import { AcademyService } from './academyService';
import { PushService } from './pushService';
import { EmailCampaignService } from './emailCampaignService';

export * from './apiConfig';
export * from './authService';
export * from './artisanService';
export * from './jobService';
export * from './paymentService';
export * from './adminService';
export * from './chatService';
export * from './proformaService';
export * from './analyticsService';
export * from './disputeService';
export * from './earningsService';
export * from './growthService';
export * from './schedulingService';
export * from './quoteService';
export * from './walletService';
export * from './catalogueService';
export * from './publicProfileService';
export * from './trustService';
export * from './safetyService';
export * from './supportService';
export * from './proService';
export * from './organizationService';
export * from './materialsService';
export * from './guaranteeService';
export * from './jobHelperService';
export * from './academyService';
export * from './pushService';
export * from './emailCampaignService';
export * from './normalizers';
export * from './constants';

export const ApiService = {
  ...AuthService,
  ...ArtisanService,
  ...JobService,
  ...PaymentService,
  ...AdminService,
  ...ChatService,
  ...ProformaService,
  ...AnalyticsService,
  ...NotificationService,
  ...DisputeService,
  ...EarningsService,
  ...GrowthService,
  ...SchedulingService,
  ...QuoteService,
  ...WalletService,
  ...CatalogueService,
  ...PublicProfileService,
  ...TrustService,
  ...SafetyService,
  ...SupportService,
  ...ProService,
  ...OrganizationService,
  ...MaterialsService,
  ...GuaranteeService,
  ...JobHelperService,
  ...AcademyService,
  ...PushService,
  ...EmailCampaignService,
  init: () => {},
};

export default ApiService;
