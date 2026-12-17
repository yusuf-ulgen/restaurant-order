namespace RestaurantOrder.Domain.Auth;

/// <summary>
/// Machine-readable security audit event type constants.
/// </summary>
public static class SecurityAuditEventType
{
    public const string LoginSucceeded = "login_succeeded";
    public const string LoginFailed = "login_failed";
    public const string SessionRefreshed = "session_refreshed";
    public const string SessionRevoked = "session_revoked";
    public const string RefreshTokenReuseDetected = "refresh_token_reuse_detected";
    public const string AccountLocked = "account_locked";
    public const string AccountUnlocked = "account_unlocked";
    public const string PasswordChanged = "password_changed";
    public const string PasswordReset = "password_reset";
    public const string RoleAssigned = "role_assigned";
    public const string RoleRemoved = "role_removed";
    public const string PinChanged = "pin_changed";
    public const string PinFailed = "pin_failed";
    public const string PinLocked = "pin_locked";
    public const string TrustedTerminalEnrolled = "trusted_terminal_enrolled";
    public const string TrustedTerminalRevoked = "trusted_terminal_revoked";

    // Platform (Phase 15)
    public const string TenantCreated = "tenant_created";
    public const string TenantSuspended = "tenant_suspended";
    public const string TenantActivated = "tenant_activated";
    public const string TenantPlanChanged = "tenant_plan_changed";
    public const string TenantAdminInvited = "tenant_admin_invited";
    public const string PlanCreated = "plan_created";
    public const string PlanUpdated = "plan_updated";
    public const string SuperAdminProvisioned = "super_admin_provisioned";

    // Restaurant Configuration
    public const string BrandCreated = "brand_created";
    public const string BrandUpdated = "brand_updated";
    public const string BrandActivated = "brand_activated";
    public const string BrandDeactivated = "brand_deactivated";
    public const string BranchCreated = "branch_created";
    public const string BranchUpdated = "branch_updated";
    public const string BranchActivated = "branch_activated";
    public const string BranchSuspended = "branch_suspended";
    public const string BranchClosed = "branch_closed";
    public const string BrandThemeUpdated = "brand_theme_updated";
    public const string BranchThemeOverrideUpdated = "branch_theme_override_updated";
    public const string BranchThemeOverrideCleared = "branch_theme_override_cleared";
    public const string BranchSettingsUpdated = "branch_settings_updated";
    public const string BranchOperatingHoursUpdated = "branch_operating_hours_updated";
    public const string DiningAreaCreated = "dining_area_created";
    public const string DiningAreaUpdated = "dining_area_updated";
    public const string DiningAreaActivated = "dining_area_activated";
    public const string DiningAreaDeactivated = "dining_area_deactivated";
    public const string DiningAreasReordered = "dining_areas_reordered";
    public const string PreparationStationCreated = "preparation_station_created";
    public const string PreparationStationUpdated = "preparation_station_updated";
    public const string PreparationStationActivated = "preparation_station_activated";
    public const string PreparationStationDeactivated = "preparation_station_deactivated";
    public const string PreparationStationsReordered = "preparation_stations_reordered";
    public const string TenantFeatureFlagsUpdated = "tenant_feature_flags_updated";
    public const string BranchFeatureFlagsUpdated = "branch_feature_flags_updated";
    public const string BranchFeatureFlagsCleared = "branch_feature_flags_cleared";

    // Menu & Catalog
    public const string MenuCreated = "menu_created";
    public const string MenuUpdated = "menu_updated";
    public const string MenuActivated = "menu_activated";
    public const string MenuArchived = "menu_archived";
    public const string MenuCategoryCreated = "menu_category_created";
    public const string MenuCategoryUpdated = "menu_category_updated";
    public const string MenuCategoryActivated = "menu_category_activated";
    public const string MenuCategoryDeactivated = "menu_category_deactivated";
    public const string MenuCategoriesReordered = "menu_categories_reordered";
    public const string MenuItemCreated = "menu_item_created";
    public const string MenuItemUpdated = "menu_item_updated";
    public const string MenuItemPriceUpdated = "menu_item_price_updated";
    public const string MenuItemActivated = "menu_item_activated";
    public const string MenuItemDeactivated = "menu_item_deactivated";
    public const string MenuItemsReordered = "menu_items_reordered";
    public const string ItemVariantCreated = "item_variant_created";
    public const string ItemVariantUpdated = "item_variant_updated";
    public const string ItemVariantPriceUpdated = "item_variant_price_updated";
    public const string ItemVariantActivated = "item_variant_activated";
    public const string ItemVariantDeactivated = "item_variant_deactivated";
    public const string ItemVariantsReordered = "item_variants_reordered";
    public const string MenuItemMetadataUpdated = "menu_item_metadata_updated";
    public const string MenuItemModifierGroupAssigned = "menu_item_modifier_group_assigned";
    public const string MenuItemModifierGroupRemoved = "menu_item_modifier_group_removed";
    public const string MenuItemModifierGroupsReordered = "menu_item_modifier_groups_reordered";
    public const string ModifierGroupCreated = "modifier_group_created";
    public const string ModifierGroupUpdated = "modifier_group_updated";
    public const string ModifierGroupActivated = "modifier_group_activated";
    public const string ModifierGroupDeactivated = "modifier_group_deactivated";
    public const string ModifierOptionCreated = "modifier_option_created";
    public const string ModifierOptionUpdated = "modifier_option_updated";
    public const string ModifierOptionPriceUpdated = "modifier_option_price_updated";
    public const string ModifierOptionActivated = "modifier_option_activated";
    public const string ModifierOptionDeactivated = "modifier_option_deactivated";
    public const string ModifierOptionsReordered = "modifier_options_reordered";

    // Catalog Availability / Quick 86
    public const string ItemAvailabilityChanged = "item_availability_changed";
    public const string ItemRestocked = "item_restocked";
    public const string ItemVariantAvailabilityChanged = "item_variant_availability_changed";
    public const string ItemVariantRestocked = "item_variant_restocked";

    // Floor & Tables (Phase 6)
    public const string RestaurantTableCreated = "restaurant_table_created";
    public const string RestaurantTableUpdated = "restaurant_table_updated";
    public const string RestaurantTableLayoutUpdated = "restaurant_table_layout_updated";
    public const string RestaurantTableActivated = "restaurant_table_activated";
    public const string RestaurantTableDeactivated = "restaurant_table_deactivated";
    public const string DiningSessionOpened = "dining_session_opened";
    public const string DiningSessionActivated = "dining_session_activated";
    public const string DiningSessionBillRequested = "dining_session_bill_requested";
    public const string DiningSessionClosed = "dining_session_closed";
    public const string DiningSessionClaimed = "dining_session_claimed";
    public const string BillDiscountChanged = "bill_discount_changed";
    public const string PaymentAccountUpdated = "payment_account_updated";

    // Printing (Phase 12)
    public const string PrinterChanged = "printer_changed";
    public const string PrintBridgeRegistered = "print_bridge_registered";
    public const string PrintBridgeRevoked = "print_bridge_revoked";
    public const string TableQrRotated = "table_qr_rotated";
    public const string QrExchanged = "qr_exchanged";

    // Customer Service Requests (Phase 7.4)
    public const string CustomerServiceRequestCreated = "customer_service_request_created";
    public const string CustomerServiceRequestCancelled = "customer_service_request_cancelled";

    // Staff Service Requests (Phase 10)
    public const string StaffServiceRequestAcknowledged = "staff_service_request_acknowledged";
    public const string StaffServiceRequestCompleted = "staff_service_request_completed";
}
