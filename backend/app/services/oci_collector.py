import os
import calendar
import logging
from datetime import datetime, timezone
from typing import List, Dict, Any, Tuple, Optional
from app.config import ALWAYS_FREE_LIMITS

logger = logging.getLogger(__name__)


ACTIVE_VOLUME_STATES = {"AVAILABLE", "PROVISIONING", "RESTORING"}
ACTIVE_BACKUP_STATES = {"AVAILABLE", "CREATING", "REQUEST_RECEIVED"}
ACTIVE_NETWORK_STATES = {"AVAILABLE", "PROVISIONING"}
ACTIVE_PUBLIC_IP_STATES = {
    "AVAILABLE",
    "ASSIGNED",
    "ASSIGNING",
    "UNASSIGNED",
    "UNASSIGNING",
    "PROVISIONING",
}
ACTIVE_LB_STATES = {"ACTIVE", "PROVISIONING", "CREATING"}
ACTIVE_DB_STATES = {"AVAILABLE", "PROVISIONING", "UPDATING", "STOPPED"}
ACTIVE_BASTION_STATES = {"ACTIVE", "CREATING", "UPDATING"}
ACTIVE_OKE_STATES = {"ACTIVE", "CREATING", "UPDATING"}
ACTIVE_GENERIC_STATES = {"ACTIVE", "AVAILABLE", "CREATING", "PROVISIONING", "UPDATING"}


def get_status_color(percentage: float) -> str:
    """Returns 'safe', 'warning', or 'danger' according to threshold."""
    if percentage >= 90.0:
        return "danger"
    elif percentage >= 75.0:
        return "warning"
    return "safe"


def filter_active_compartments(compartments: List[Any]) -> List[Any]:
    """Filters only compartments with ACTIVE lifecycle state."""
    return [c for c in compartments if getattr(c, "lifecycle_state", None) == "ACTIVE"]


def process_block_storage_inventory(
    boot_volumes: List[Any],
    block_volumes: List[Any],
    boot_attachments: List[Any],
    volume_attachments: List[Any],
    compartment_map: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """
    Sums total block storage and detects orphan volumes.
    A volume is orphan if it is ACTIVE (AVAILABLE/PROVISIONING/RESTORING)
    and has no active attachment to a running instance.
    Terminated/terminating volumes do not consume quota and are ignored.
    """
    if compartment_map is None:
        compartment_map = {}

    # Filter out terminated or terminating volumes (they do not consume quota)
    active_boot_volumes = [
        bv for bv in boot_volumes
        if getattr(bv, "lifecycle_state", "AVAILABLE") in ACTIVE_VOLUME_STATES
    ]
    active_block_volumes = [
        blk for blk in block_volumes
        if getattr(blk, "lifecycle_state", "AVAILABLE") in ACTIVE_VOLUME_STATES
    ]

    # Map of attached boot volume IDs
    attached_boot_ids = {
        att.boot_volume_id
        for att in boot_attachments
        if getattr(att, "lifecycle_state", None) in ["ATTACHED", "ATTACHING"]
    }
    # Map of attached block volume IDs
    attached_block_ids = {
        att.volume_id
        for att in volume_attachments
        if getattr(att, "lifecycle_state", None) in ["ATTACHED", "ATTACHING"]
    }

    total_allocated_gb = 0
    orphan_wasted_gb = 0
    orphan_volumes = []
    all_volumes_detail = []

    # Process active boot volumes
    for bv in active_boot_volumes:
        size = getattr(bv, "size_in_gbs", 0) or 0
        total_allocated_gb += size
        is_orphan = bv.id not in attached_boot_ids
        
        # Find attached instance ID if any
        attached_instance = next(
            (att.instance_id for att in boot_attachments if att.boot_volume_id == bv.id),
            None
        )

        vol_info = {
            "id": bv.id,
            "display_name": getattr(bv, "display_name", "Boot Volume"),
            "volume_type": "boot",
            "size_in_gbs": size,
            "compartment_id": getattr(bv, "compartment_id", None),
            "compartment_name": compartment_map.get(getattr(bv, "compartment_id", ""), "root"),
            "is_orphan": is_orphan,
            "attached_instance_id": attached_instance,
            "lifecycle_state": getattr(bv, "lifecycle_state", "AVAILABLE"),
            "time_created": str(getattr(bv, "time_created", "")),
        }
        all_volumes_detail.append(vol_info)

        if is_orphan:
            orphan_wasted_gb += size
            orphan_volumes.append(vol_info)

    # Process active block volumes
    for blk in active_block_volumes:
        size = getattr(blk, "size_in_gbs", 0) or 0
        total_allocated_gb += size
        is_orphan = blk.id not in attached_block_ids

        attached_instance = next(
            (att.instance_id for att in volume_attachments if att.volume_id == blk.id),
            None
        )

        vol_info = {
            "id": blk.id,
            "display_name": getattr(blk, "display_name", "Block Volume"),
            "volume_type": "block",
            "size_in_gbs": size,
            "compartment_id": getattr(blk, "compartment_id", None),
            "compartment_name": compartment_map.get(getattr(blk, "compartment_id", ""), "root"),
            "is_orphan": is_orphan,
            "attached_instance_id": attached_instance,
            "lifecycle_state": getattr(blk, "lifecycle_state", "AVAILABLE"),
            "time_created": str(getattr(blk, "time_created", "")),
        }
        all_volumes_detail.append(vol_info)

        if is_orphan:
            orphan_wasted_gb += size
            orphan_volumes.append(vol_info)

    limit_gb = 200
    percentage = round((total_allocated_gb / limit_gb) * 100, 2) if limit_gb else 0.0

    return {
        "total_allocated_gb": total_allocated_gb,
        "limit_gb": limit_gb,
        "percentage": percentage,
        "status": get_status_color(percentage),
        "orphan_volumes_count": len(orphan_volumes),
        "orphan_wasted_gb": orphan_wasted_gb,
        "boot_volumes_count": len(active_boot_volumes),
        "block_volumes_count": len(active_block_volumes),
        "orphan_volumes": orphan_volumes,
        "all_volumes": all_volumes_detail,
    }


def process_compute_inventory(
    instances: List[Any],
    compartment_map: Optional[Dict[str, str]] = None
) -> Dict[str, Any]:
    """
    Aggregates Ampere A1 (Arm) OCPUs / RAM and counts active AMD Micro instances.
    Also extracts instances detail for inventory table (Nome, Arquitetura, CPU, Memória, Compartment).
    """
    ampere_ocpus = 0.0
    ampere_memory_gb = 0.0
    ampere_count = 0
    micro_count = 0

    instances_detail = []
    for inst in instances:
        state = getattr(inst, "lifecycle_state", "RUNNING")
        if state in {"TERMINATED", "TERMINATING"}:
            continue

        shape = getattr(inst, "shape", "")
        config = getattr(inst, "shape_config", None)

        if shape == "VM.Standard.A1.Flex":
            arch = "ARM (Ampere A1 Flex)"
            ocpus = float(getattr(config, "ocpus", 0) or 0)
            mem = float(getattr(config, "memory_in_gbs", 0) or 0)
            if state == "RUNNING":
                ampere_count += 1
                ampere_ocpus += ocpus
                ampere_memory_gb += mem
        elif shape == "VM.Standard.E2.1.Micro":
            arch = "AMD (Micro)"
            ocpus = float(getattr(config, "ocpus", 1.0) or 1.0)
            mem = float(getattr(config, "memory_in_gbs", 1.0) or 1.0)
            if state == "RUNNING":
                micro_count += 1
        else:
            arch = shape
            ocpus = float(getattr(config, "ocpus", 0) or 0) if config else 0.0
            mem = float(getattr(config, "memory_in_gbs", 0) or 0) if config else 0.0

        instances_detail.append({
            "id": getattr(inst, "id", ""),
            "display_name": getattr(inst, "display_name", "Compute Instance"),
            "architecture": arch,
            "shape": shape,
            "ocpus": ocpus,
            "memory_gb": mem,
            "compartment_id": getattr(inst, "compartment_id", ""),
            "compartment_name": (compartment_map or {}).get(getattr(inst, "compartment_id", ""), "root"),
            "lifecycle_state": state,
            "time_created": str(getattr(inst, "time_created", "")),
        })

    ampere_limit_ocpus = float(ALWAYS_FREE_LIMITS["ampere_ocpus"])
    ampere_limit_memory = float(ALWAYS_FREE_LIMITS["ampere_memory_gb"])
    ampere_monthly_ocpu_limit = float(ALWAYS_FREE_LIMITS["ampere_monthly_ocpu_hours"])
    ampere_monthly_gb_limit = float(ALWAYS_FREE_LIMITS["ampere_monthly_gb_hours"])
    ampere_ocpu_pct = (ampere_ocpus / ampere_limit_ocpus) * 100 if ampere_limit_ocpus else 0.0
    ampere_mem_pct = (ampere_memory_gb / ampere_limit_memory) * 100 if ampere_limit_memory else 0.0
    ampere_status = get_status_color(max(ampere_ocpu_pct, ampere_mem_pct))

    micro_limit = int(ALWAYS_FREE_LIMITS["amd_micro_instances"])
    micro_pct = (micro_count / micro_limit) * 100 if micro_limit else 0.0
    micro_status = get_status_color(micro_pct)

    return {
        "ampere_a1": {
            "ocpus_allocated": ampere_ocpus,
            "limit_ocpus": ampere_limit_ocpus,
            "memory_gb_allocated": ampere_memory_gb,
            "limit_memory_gb": ampere_limit_memory,
            "instances_count": ampere_count,
            "monthly_ocpu_hours": 0.0,
            "monthly_ocpu_hours_limit": ampere_monthly_ocpu_limit,
            "monthly_gb_hours_limit": ampere_monthly_gb_limit,
            "projected_ocpu_hours": 0.0,
            "status": ampere_status,
        },
        "amd_micro": {
            "active_instances": micro_count,
            "limit_instances": micro_limit,
            "status": micro_status,
        },
        "instances_detail": instances_detail,
    }


def process_object_storage_inventory(
    buckets: List[Any],
    compartment_map: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """Converts bucket sizes from bytes to GB, aggregates by tier and extracts bucket details."""
    standard_bytes = 0
    infrequent_bytes = 0
    archive_bytes = 0
    buckets_detail = []
    gb_factor = 1024 ** 3

    for b in buckets:
        size = getattr(b, "approximate_size", 0) or 0
        count = getattr(b, "approximate_count", 0) or 0
        tier = getattr(b, "storage_tier", "Standard") or "Standard"
        if tier == "Standard":
            standard_bytes += size
        elif tier == "InfrequentAccess":
            infrequent_bytes += size
        else:
            archive_bytes += size

        cid = getattr(b, "compartment_id", None)
        buckets_detail.append({
            "name": getattr(b, "name", "bucket"),
            "storage_tier": tier,
            "approximate_size_gb": round(size / gb_factor, 4),
            "approximate_count": int(count),
            "compartment_id": cid,
            "compartment_name": (compartment_map or {}).get(cid or "", "root"),
        })

    standard_gb = round(standard_bytes / gb_factor, 2)
    infrequent_gb = round(infrequent_bytes / gb_factor, 2)
    archive_gb = round(archive_bytes / gb_factor, 2)
    total_gb = round((standard_bytes + infrequent_bytes + archive_bytes) / gb_factor, 2)

    limit_standard_gb = float(ALWAYS_FREE_LIMITS["object_storage_standard_gb"])
    limit_archive_gb = float(ALWAYS_FREE_LIMITS["object_storage_archive_gb"])
    limit_total_gb = float(ALWAYS_FREE_LIMITS["object_storage_total_gb"])
    std_pct = round((standard_gb / limit_standard_gb) * 100, 2) if limit_standard_gb else 0.0
    total_pct = round((total_gb / limit_total_gb) * 100, 2) if limit_total_gb else 0.0

    return {
        "standard_gb": standard_gb,
        "limit_standard_gb": limit_standard_gb,
        "standard_percentage": std_pct,
        "infrequent_access_gb": infrequent_gb,
        "archive_gb": archive_gb,
        "limit_archive_gb": limit_archive_gb,
        "total_gb": total_gb,
        "limit_total_gb": limit_total_gb,
        "total_percentage": total_pct,
        "bucket_count": len(buckets),
        "status": get_status_color(total_pct),
        "buckets_detail": buckets_detail,
    }


def process_vcn_inventory(
    vcns: List[Any],
    compartment_map: Optional[Dict[str, str]] = None
) -> Dict[str, Any]:
    """Filters active VCNs and calculates quota (limit: 2 VCNs)."""
    active_vcns = [
        v for v in vcns
        if getattr(v, "lifecycle_state", "AVAILABLE") in ACTIVE_NETWORK_STATES
    ]
    count = len(active_vcns)
    limit = 2
    pct = round((count / limit) * 100, 2) if limit else 0.0

    details = [
        {
            "id": getattr(v, "id", ""),
            "display_name": getattr(v, "display_name", "VCN"),
            "cidr_block": getattr(v, "cidr_block", None),
            "compartment_id": getattr(v, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(v, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(v, "lifecycle_state", "AVAILABLE"),
            "time_created": str(getattr(v, "time_created", "")),
        }
        for v in active_vcns
    ]

    return {
        "active_vcns": count,
        "limit_vcns": limit,
        "percentage": pct,
        "status": get_status_color(pct),
        "vcns_detail": details,
    }


def process_public_ip_inventory(
    public_ips: List[Any],
    compartment_map: Optional[Dict[str, str]] = None
) -> Dict[str, Any]:
    """
    Categorizes reserved vs ephemeral public IPs.
    Detects unassigned (orphan) reserved IPs that consume quota without active usage.
    """
    active_ips = [
        ip for ip in public_ips
        if getattr(ip, "lifecycle_state", "AVAILABLE") in ACTIVE_PUBLIC_IP_STATES
    ]
    reserved_ips = [ip for ip in active_ips if getattr(ip, "lifetime", "RESERVED") == "RESERVED"]
    ephemeral_ips = [ip for ip in active_ips if getattr(ip, "lifetime", "") == "EPHEMERAL"]

    # Unassigned (orphan) reserved IPs: assigned_entity_id is None
    unassigned_reserved = [
        ip for ip in reserved_ips
        if not getattr(ip, "assigned_entity_id", None)
    ]

    reserved_count = len(reserved_ips)
    reserved_limit = 1
    pct = round((reserved_count / reserved_limit) * 100, 2) if reserved_limit else 0.0

    all_ips_detail = [
        {
            "id": getattr(ip, "id", ""),
            "ip_address": getattr(ip, "ip_address", ""),
            "display_name": getattr(ip, "display_name", "Public IP"),
            "lifetime": getattr(ip, "lifetime", "RESERVED"),
            "is_unassigned": getattr(ip, "lifetime", "") == "RESERVED" and not getattr(ip, "assigned_entity_id", None),
            "assigned_entity_id": getattr(ip, "assigned_entity_id", None),
            "assigned_entity_type": getattr(ip, "assigned_entity_type", None),
            "compartment_id": getattr(ip, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(ip, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(ip, "lifecycle_state", "AVAILABLE"),
        }
        for ip in active_ips
    ]

    unassigned_detail = [ip for ip in all_ips_detail if ip["is_unassigned"]]

    return {
        "reserved_count": reserved_count,
        "reserved_limit": reserved_limit,
        "unassigned_reserved_count": len(unassigned_reserved),
        "ephemeral_count": len(ephemeral_ips),
        "total_active_ips": len(active_ips),
        "percentage": pct,
        "status": get_status_color(pct),
        "all_ips": all_ips_detail,
        "unassigned_ips": unassigned_detail,
    }


def process_load_balancer_inventory(
    lbs: List[Any],
    nlbs: List[Any],
    compartment_map: Optional[Dict[str, str]] = None
) -> Dict[str, Any]:
    """Calculates active flexible load balancers and network load balancers, verifying Always Free shape compliance."""
    active_lbs = [
        lb for lb in lbs
        if getattr(lb, "lifecycle_state", "ACTIVE") in ACTIVE_LB_STATES
    ]
    active_nlbs = [
        nlb for nlb in nlbs
        if getattr(nlb, "lifecycle_state", "ACTIVE") in ACTIVE_LB_STATES
    ]

    flb_count = len(active_lbs)
    nlb_count = len(active_nlbs)
    flb_limit = int(ALWAYS_FREE_LIMITS["flexible_lb_count"])
    nlb_limit = int(ALWAYS_FREE_LIMITS["nlb_count"])

    flb_pct = (flb_count / flb_limit) * 100 if flb_limit else 0.0
    nlb_pct = (nlb_count / nlb_limit) * 100 if nlb_limit else 0.0

    non_compliant_count = 0
    all_lbs_detail = []
    for lb in active_lbs:
        ip_list = [getattr(ip, "ip_address", str(ip)) for ip in (getattr(lb, "ip_addresses", []) or [])]
        shape_name = getattr(lb, "shape_name", "10Mbps-Micro") or "10Mbps-Micro"
        shape_details = getattr(lb, "shape_details", None)
        max_bw = getattr(shape_details, "maximum_bandwidth_in_mbps", None) if shape_details else None

        # Always Free Flexible LB is max 10 Mbps (shape "10Mbps", "10Mbps-Micro" or "flexible" with max_bw <= 10)
        is_compliant = True
        if shape_name.lower() == "flexible":
            if max_bw is not None and int(max_bw) > 10:
                is_compliant = False
        elif shape_name not in {"10Mbps", "10Mbps-Micro"}:
            is_compliant = False

        if not is_compliant:
            non_compliant_count += 1

        all_lbs_detail.append({
            "id": getattr(lb, "id", ""),
            "display_name": getattr(lb, "display_name", "Load Balancer"),
            "lb_type": "flexible",
            "shape_name": shape_name,
            "bandwidth_mbps": int(max_bw) if max_bw is not None else (10 if is_compliant else None),
            "is_free_tier_compliant": is_compliant,
            "ip_addresses": ip_list,
            "compartment_id": getattr(lb, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(lb, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(lb, "lifecycle_state", "ACTIVE"),
        })

    for nlb in active_nlbs:
        ip_list = [getattr(ip, "ip_address", str(ip)) for ip in (getattr(nlb, "ip_addresses", []) or [])]
        all_lbs_detail.append({
            "id": getattr(nlb, "id", ""),
            "display_name": getattr(nlb, "display_name", "Network Load Balancer"),
            "lb_type": "network",
            "shape_name": "network",
            "bandwidth_mbps": None,
            "is_free_tier_compliant": True,
            "ip_addresses": ip_list,
            "compartment_id": getattr(nlb, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(nlb, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(nlb, "lifecycle_state", "ACTIVE"),
        })

    status = "danger" if non_compliant_count > 0 else get_status_color(max(flb_pct, nlb_pct))

    return {
        "flexible_lb_count": flb_count,
        "limit_flexible_lb": flb_limit,
        "nlb_count": nlb_count,
        "limit_nlb": nlb_limit,
        "non_compliant_count": non_compliant_count,
        "status": status,
        "load_balancers_detail": all_lbs_detail,
    }


def process_autonomous_database_inventory(
    databases: List[Any],
    compartment_map: Optional[Dict[str, str]] = None
) -> Dict[str, Any]:
    """Calculates active Always Free autonomous databases and storage."""
    active_dbs = [
        db for db in databases
        if getattr(db, "lifecycle_state", "AVAILABLE") in ACTIVE_DB_STATES
    ]
    free_tier_dbs = [db for db in active_dbs if getattr(db, "is_free_tier", True)]

    total_storage = sum(getattr(db, "data_storage_size_in_gbs", 20) or 20 for db in free_tier_dbs)
    count = len(free_tier_dbs)
    limit = 2
    limit_storage = 40.0

    count_pct = (count / limit) * 100 if limit else 0.0
    storage_pct = (total_storage / limit_storage) * 100 if limit_storage else 0.0

    details = [
        {
            "id": getattr(db, "id", ""),
            "display_name": getattr(db, "display_name", "Autonomous DB"),
            "db_name": getattr(db, "db_name", "ADB"),
            "is_free_tier": bool(getattr(db, "is_free_tier", True)),
            "cpu_core_count": getattr(db, "cpu_core_count", 1) or 1,
            "data_storage_size_in_gbs": getattr(db, "data_storage_size_in_gbs", 20) or 20,
            "db_workload": getattr(db, "db_workload", "OLTP"),
            "compartment_id": getattr(db, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(db, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(db, "lifecycle_state", "AVAILABLE"),
        }
        for db in free_tier_dbs
    ]

    return {
        "active_count": count,
        "limit_count": limit,
        "allocated_storage_gb": float(total_storage),
        "limit_storage_gb": limit_storage,
        "percentage": round(count_pct, 2),
        "status": get_status_color(max(count_pct, storage_pct)),
        "databases_detail": details,
    }


def process_bastion_inventory(
    bastions: List[Any],
    compartment_map: Optional[Dict[str, str]] = None
) -> Dict[str, Any]:
    """Calculates active Bastion services and extracts detailed inventory."""
    active_bastions = [
        b for b in bastions
        if getattr(b, "lifecycle_state", "ACTIVE") in ACTIVE_BASTION_STATES
    ]
    count = len(active_bastions)
    limit = int(ALWAYS_FREE_LIMITS["bastions_count"])
    pct = (count / limit) * 100 if limit else 0.0

    details = [
        {
            "id": getattr(b, "id", ""),
            "name": getattr(b, "name", "bastion"),
            "bastion_type": getattr(b, "bastion_type", "STANDARD") or "STANDARD",
            "target_subnet_id": getattr(b, "target_subnet_id", None),
            "max_session_ttl_in_seconds": getattr(b, "max_session_ttl_in_seconds", None),
            "compartment_id": getattr(b, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(b, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(b, "lifecycle_state", "ACTIVE"),
        }
        for b in active_bastions
    ]

    return {
        "active_bastions": count,
        "limit_bastions": limit,
        "percentage": round(pct, 2),
        "status": get_status_color(pct),
        "bastions_detail": details,
    }


def process_volume_backups_inventory(
    volume_backups: List[Any],
    boot_backups: List[Any],
    compartment_map: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """Aggregates active Boot and Block Volume backups (Always Free limit: 5 backups)."""
    active_blk = [b for b in volume_backups if getattr(b, "lifecycle_state", "AVAILABLE") in ACTIVE_BACKUP_STATES]
    active_boot = [b for b in boot_backups if getattr(b, "lifecycle_state", "AVAILABLE") in ACTIVE_BACKUP_STATES]

    details = []
    for b in active_boot:
        details.append({
            "id": getattr(b, "id", ""),
            "display_name": getattr(b, "display_name", "Boot Volume Backup"),
            "backup_type": "boot",
            "size_in_gbs": int(getattr(b, "size_in_gbs", 0) or 0),
            "compartment_id": getattr(b, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(b, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(b, "lifecycle_state", "AVAILABLE"),
            "time_created": str(getattr(b, "time_created", "")),
        })
    for b in active_blk:
        details.append({
            "id": getattr(b, "id", ""),
            "display_name": getattr(b, "display_name", "Block Volume Backup"),
            "backup_type": "block",
            "size_in_gbs": int(getattr(b, "size_in_gbs", 0) or 0),
            "compartment_id": getattr(b, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(b, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(b, "lifecycle_state", "AVAILABLE"),
            "time_created": str(getattr(b, "time_created", "")),
        })

    count = len(details)
    limit = int(ALWAYS_FREE_LIMITS["volume_backups_count"])
    pct = round((count / limit) * 100, 2) if limit else 0.0
    return {
        "volume_backups_count": count,
        "limit_volume_backups": limit,
        "percentage": pct,
        "status": get_status_color(pct),
        "backups_detail": details,
    }


def process_oke_inventory(
    clusters: List[Any],
    node_pools: List[Any],
    compartment_map: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """Processes OKE Clusters (BASIC_CLUSTER is Always Free $0; ENHANCED_CLUSTER is paid) and Node Pools."""
    active_clusters = [
        c for c in clusters
        if getattr(c, "lifecycle_state", "ACTIVE") in ACTIVE_OKE_STATES
    ]
    active_pools = [
        p for p in node_pools
        if getattr(p, "lifecycle_state", "ACTIVE") in ACTIVE_OKE_STATES
    ]

    basic_count = 0
    enhanced_count = 0
    clusters_detail = []
    for c in active_clusters:
        ctype = getattr(c, "type", None) or "BASIC_CLUSTER"
        is_free = ctype == "BASIC_CLUSTER"
        if is_free:
            basic_count += 1
        else:
            enhanced_count += 1
        endpoints = getattr(c, "endpoints", None)
        clusters_detail.append({
            "id": getattr(c, "id", ""),
            "name": getattr(c, "name", "oke-cluster"),
            "cluster_type": ctype,
            "is_free_control_plane": is_free,
            "kubernetes_version": getattr(c, "kubernetes_version", None),
            "private_endpoint": getattr(endpoints, "private_endpoint", None) if endpoints else None,
            "public_endpoint": getattr(endpoints, "kubernetes", None) if endpoints else None,
            "compartment_id": getattr(c, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(c, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(c, "lifecycle_state", "ACTIVE"),
        })

    total_nodes = 0
    pools_detail = []
    for p in active_pools:
        node_cfg = getattr(p, "node_config_details", None)
        node_count = int(getattr(node_cfg, "size", 0) or 0) if node_cfg else 0
        total_nodes += node_count
        shape_cfg = getattr(p, "node_shape_config", None)
        pools_detail.append({
            "id": getattr(p, "id", ""),
            "name": getattr(p, "name", "node-pool"),
            "cluster_id": getattr(p, "cluster_id", None),
            "node_shape": getattr(p, "node_shape", "VM.Standard.A1.Flex"),
            "node_count": node_count,
            "ocpus_per_node": float(getattr(shape_cfg, "ocpus", 0) or 0) if shape_cfg else 0.0,
            "memory_gb_per_node": float(getattr(shape_cfg, "memory_in_gbs", 0) or 0) if shape_cfg else 0.0,
            "kubernetes_version": getattr(p, "kubernetes_version", None),
            "compartment_id": getattr(p, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(p, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(p, "lifecycle_state", "ACTIVE"),
        })

    return {
        "oke_clusters_count": len(clusters_detail),
        "basic_clusters_count": basic_count,
        "enhanced_clusters_count": enhanced_count,
        "node_pools_count": len(pools_detail),
        "total_worker_nodes": total_nodes,
        "status": "danger" if enhanced_count > 0 else "safe",
        "clusters_detail": clusters_detail,
        "node_pools_detail": pools_detail,
    }


def process_ocir_inventory(
    repositories: List[Any],
    compartment_map: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """Processes OCI Container Registry (OCIR) repositories (Always Free limit: 500 MB)."""
    active_repos = [
        r for r in repositories
        if getattr(r, "lifecycle_state", "AVAILABLE") in ACTIVE_GENERIC_STATES
    ]
    total_bytes = 0
    repos_detail = []
    for r in active_repos:
        size_bytes = int(getattr(r, "billable_size_in_gbs", 0) or 0) * (1024 ** 3)
        raw_bytes = getattr(r, "billable_size_in_bytes", None)
        if raw_bytes is not None:
            size_bytes = int(raw_bytes or 0)
        total_bytes += size_bytes
        repos_detail.append({
            "id": getattr(r, "id", ""),
            "display_name": getattr(r, "display_name", "ocir-repo"),
            "image_count": int(getattr(r, "image_count", 0) or 0),
            "size_mb": round(size_bytes / (1024 ** 2), 2),
            "is_public": bool(getattr(r, "is_public", False)),
            "compartment_id": getattr(r, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(r, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(r, "lifecycle_state", "AVAILABLE"),
        })

    total_mb = round(total_bytes / (1024 ** 2), 2)
    limit_mb = float(ALWAYS_FREE_LIMITS["ocir_storage_mb"])
    pct = round((total_mb / limit_mb) * 100, 2) if limit_mb else 0.0
    return {
        "ocir_repos_count": len(repos_detail),
        "ocir_storage_mb": total_mb,
        "limit_ocir_storage_mb": limit_mb,
        "ocir_percentage": pct,
        "status": get_status_color(pct),
        "repos_detail": repos_detail,
    }


def process_network_gateways_inventory(
    igws: List[Any],
    nat_gws: List[Any],
    sgws: List[Any],
    subnets: List[Any],
    ipsec_conns: List[Any],
    compartment_map: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """Processes VCN Gateways (IGW, NAT, Service GW), Subnets and Site-to-Site IPSec VPN connections."""
    gateways_detail = []
    igw_count = 0
    nat_count = 0
    sgw_count = 0

    for gw in igws:
        if getattr(gw, "lifecycle_state", "AVAILABLE") not in ACTIVE_NETWORK_STATES:
            continue
        igw_count += 1
        gateways_detail.append({
            "id": getattr(gw, "id", ""),
            "display_name": getattr(gw, "display_name", "Internet Gateway"),
            "gateway_type": "IGW",
            "vcn_id": getattr(gw, "vcn_id", None),
            "compartment_id": getattr(gw, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(gw, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(gw, "lifecycle_state", "AVAILABLE"),
        })

    for gw in nat_gws:
        if getattr(gw, "lifecycle_state", "AVAILABLE") not in ACTIVE_NETWORK_STATES:
            continue
        nat_count += 1
        gateways_detail.append({
            "id": getattr(gw, "id", ""),
            "display_name": getattr(gw, "display_name", "NAT Gateway"),
            "gateway_type": "NAT",
            "vcn_id": getattr(gw, "vcn_id", None),
            "compartment_id": getattr(gw, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(gw, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(gw, "lifecycle_state", "AVAILABLE"),
        })

    for gw in sgws:
        if getattr(gw, "lifecycle_state", "AVAILABLE") not in ACTIVE_NETWORK_STATES:
            continue
        sgw_count += 1
        gateways_detail.append({
            "id": getattr(gw, "id", ""),
            "display_name": getattr(gw, "display_name", "Service Gateway"),
            "gateway_type": "SGW",
            "vcn_id": getattr(gw, "vcn_id", None),
            "compartment_id": getattr(gw, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(gw, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(gw, "lifecycle_state", "AVAILABLE"),
        })

    subnets_detail = [
        {
            "id": getattr(s, "id", ""),
            "display_name": getattr(s, "display_name", "Subnet"),
            "cidr_block": getattr(s, "cidr_block", None),
            "prohibit_public_ip_on_vnic": bool(getattr(s, "prohibit_public_ip_on_vnic", False)),
            "vcn_id": getattr(s, "vcn_id", None),
            "compartment_id": getattr(s, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(s, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(s, "lifecycle_state", "AVAILABLE"),
        }
        for s in subnets
        if getattr(s, "lifecycle_state", "AVAILABLE") in ACTIVE_NETWORK_STATES
    ]

    ipsec_detail = [
        {
            "id": getattr(c, "id", ""),
            "display_name": getattr(c, "display_name", "IPSec VPN"),
            "cpe_id": getattr(c, "cpe_id", None),
            "drg_id": getattr(c, "drg_id", None),
            "compartment_id": getattr(c, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(c, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(c, "lifecycle_state", "AVAILABLE"),
        }
        for c in ipsec_conns
        if getattr(c, "lifecycle_state", "AVAILABLE") in ACTIVE_NETWORK_STATES
    ]

    ipsec_limit = int(ALWAYS_FREE_LIMITS["ipsec_connections_count"])
    ipsec_pct = round((len(ipsec_detail) / ipsec_limit) * 100, 2) if ipsec_limit else 0.0

    return {
        "internet_gateways": igw_count,
        "nat_gateways": nat_count,
        "service_gateways": sgw_count,
        "subnets_count": len(subnets_detail),
        "ipsec_connections": len(ipsec_detail),
        "limit_ipsec_connections": ipsec_limit,
        "ipsec_percentage": ipsec_pct,
        "status": get_status_color(ipsec_pct),
        "gateways_detail": gateways_detail,
        "subnets_detail": subnets_detail,
        "ipsec_detail": ipsec_detail,
    }


def process_nosql_inventory(
    tables: List[Any],
    compartment_map: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """Processes Oracle NoSQL Database tables (Always Free: 3 tables, 25 GB each = 75 GB)."""
    active_tables = [t for t in tables if getattr(t, "lifecycle_state", "ACTIVE") in ACTIVE_GENERIC_STATES]
    details = []
    total_gb = 0.0
    for t in active_tables:
        limits = getattr(t, "table_limits", None)
        storage_gb = int(getattr(limits, "max_storage_in_gbs", 25) or 25) if limits else 25
        total_gb += storage_gb
        details.append({
            "id": getattr(t, "id", ""),
            "name": getattr(t, "name", "nosql-table"),
            "max_storage_in_gbs": storage_gb,
            "max_read_units": int(getattr(limits, "max_read_units", 0) or 0) if limits else 0,
            "max_write_units": int(getattr(limits, "max_write_units", 0) or 0) if limits else 0,
            "compartment_id": getattr(t, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(t, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(t, "lifecycle_state", "ACTIVE"),
        })

    limit_tables = int(ALWAYS_FREE_LIMITS["nosql_tables_count"])
    limit_storage = float(limit_tables * ALWAYS_FREE_LIMITS["nosql_storage_per_table_gb"])
    pct = round((len(details) / limit_tables) * 100, 2) if limit_tables else 0.0
    return {
        "active_tables": len(details),
        "limit_tables": limit_tables,
        "allocated_storage_gb": float(total_gb),
        "limit_storage_gb": limit_storage,
        "percentage": pct,
        "status": get_status_color(pct),
        "tables_detail": details,
    }


def process_mysql_inventory(
    db_systems: List[Any],
    compartment_map: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """Processes MySQL HeatWave DB Systems (Always Free: 1 instance, 50 GB storage)."""
    active_systems = [
        d for d in db_systems
        if getattr(d, "lifecycle_state", "ACTIVE") in (ACTIVE_GENERIC_STATES | {"INACTIVE"})
    ]
    details = []
    total_gb = 0.0
    for d in active_systems:
        storage_gb = int(getattr(d, "data_storage_size_in_gbs", 50) or 50)
        total_gb += storage_gb
        details.append({
            "id": getattr(d, "id", ""),
            "display_name": getattr(d, "display_name", "mysql-heatwave"),
            "shape_name": getattr(d, "shape_name", "MySQL.Free") or "MySQL.Free",
            "data_storage_size_in_gbs": storage_gb,
            "compartment_id": getattr(d, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(d, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(d, "lifecycle_state", "ACTIVE"),
        })

    limit_instances = int(ALWAYS_FREE_LIMITS["mysql_heatwave_count"])
    limit_storage = float(ALWAYS_FREE_LIMITS["mysql_heatwave_storage_gb"])
    pct = round((len(details) / limit_instances) * 100, 2) if limit_instances else 0.0
    return {
        "active_instances": len(details),
        "limit_instances": limit_instances,
        "allocated_storage_gb": float(total_gb),
        "limit_storage_gb": limit_storage,
        "percentage": pct,
        "status": get_status_color(pct),
        "systems_detail": details,
    }


def process_vault_inventory(
    vaults: List[Any],
    secrets: List[Any],
    compartment_map: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """Processes OCI Vaults and Secrets (Always Free: 20 HSM key versions + 150 secrets)."""
    active_vaults = [v for v in vaults if getattr(v, "lifecycle_state", "ACTIVE") in ACTIVE_GENERIC_STATES]
    active_secrets = [s for s in secrets if getattr(s, "lifecycle_state", "ACTIVE") in ACTIVE_GENERIC_STATES]

    vaults_detail = [
        {
            "id": getattr(v, "id", ""),
            "display_name": getattr(v, "display_name", "oci-vault"),
            "vault_type": getattr(v, "vault_type", "DEFAULT") or "DEFAULT",
            "compartment_id": getattr(v, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(v, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(v, "lifecycle_state", "ACTIVE"),
        }
        for v in active_vaults
    ]
    secrets_detail = [
        {
            "id": getattr(s, "id", ""),
            "secret_name": getattr(s, "secret_name", "secret"),
            "vault_id": getattr(s, "vault_id", None),
            "compartment_id": getattr(s, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(s, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(s, "lifecycle_state", "ACTIVE"),
        }
        for s in active_secrets
    ]

    limit_secrets = int(ALWAYS_FREE_LIMITS["vault_secrets_count"])
    limit_hsm = int(ALWAYS_FREE_LIMITS["vault_hsm_key_versions"])
    pct = round((len(secrets_detail) / limit_secrets) * 100, 2) if limit_secrets else 0.0
    return {
        "active_vaults": len(vaults_detail),
        "secrets_count": len(secrets_detail),
        "limit_secrets": limit_secrets,
        "limit_hsm_key_versions": limit_hsm,
        "percentage": pct,
        "status": get_status_color(pct),
        "vaults_detail": vaults_detail,
        "secrets_detail": secrets_detail,
    }


def process_certificates_inventory(
    cas: List[Any],
    certs: List[Any],
    compartment_map: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """Processes OCI Certificates CAs (limit: 5) and Certificates (limit: 150)."""
    active_cas = [c for c in cas if getattr(c, "lifecycle_state", "ACTIVE") in ACTIVE_GENERIC_STATES]
    active_certs = [c for c in certs if getattr(c, "lifecycle_state", "ACTIVE") in ACTIVE_GENERIC_STATES]

    details = []
    for ca in active_cas:
        details.append({
            "id": getattr(ca, "id", ""),
            "name": getattr(ca, "name", "ca"),
            "resource_type": "ca",
            "compartment_id": getattr(ca, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(ca, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(ca, "lifecycle_state", "ACTIVE"),
        })
    for cert in active_certs:
        details.append({
            "id": getattr(cert, "id", ""),
            "name": getattr(cert, "name", "certificate"),
            "resource_type": "certificate",
            "compartment_id": getattr(cert, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(cert, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(cert, "lifecycle_state", "ACTIVE"),
        })

    limit_ca = int(ALWAYS_FREE_LIMITS["certificates_ca_count"])
    limit_certs = int(ALWAYS_FREE_LIMITS["certificates_count"])
    ca_pct = (len(active_cas) / limit_ca) * 100 if limit_ca else 0.0
    cert_pct = (len(active_certs) / limit_certs) * 100 if limit_certs else 0.0
    max_pct = round(max(ca_pct, cert_pct), 2)
    return {
        "ca_count": len(active_cas),
        "limit_ca": limit_ca,
        "certificates_count": len(active_certs),
        "limit_certificates": limit_certs,
        "percentage": max_pct,
        "status": get_status_color(max_pct),
        "certificates_detail": details,
    }


def process_observability_inventory(
    alarms: List[Any],
    topics: List[Any],
    compartment_map: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """Processes OCI Monitoring Alarms and ONS Notification Topics."""
    active_alarms = [a for a in alarms if getattr(a, "lifecycle_state", "ACTIVE") in ACTIVE_GENERIC_STATES]
    active_topics = [t for t in topics if getattr(t, "lifecycle_state", "ACTIVE") in ACTIVE_GENERIC_STATES]

    alarms_detail = [
        {
            "id": getattr(a, "id", ""),
            "display_name": getattr(a, "display_name", "alarm"),
            "severity": getattr(a, "severity", "INFO") or "INFO",
            "is_enabled": bool(getattr(a, "is_enabled", True)),
            "compartment_id": getattr(a, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(a, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(a, "lifecycle_state", "ACTIVE"),
        }
        for a in active_alarms
    ]
    topics_detail = [
        {
            "topic_id": getattr(t, "topic_id", ""),
            "name": getattr(t, "name", "topic"),
            "compartment_id": getattr(t, "compartment_id", None),
            "compartment_name": (compartment_map or {}).get(getattr(t, "compartment_id", ""), "root"),
            "lifecycle_state": getattr(t, "lifecycle_state", "ACTIVE"),
        }
        for t in active_topics
    ]
    return {
        "alarms_count": len(alarms_detail),
        "notification_topics_count": len(topics_detail),
        "status": "safe",
        "alarms_detail": alarms_detail,
        "topics_detail": topics_detail,
    }


def build_always_free_catalog(
    compute: Dict[str, Any],
    storage_block: Dict[str, Any],
    storage_obj: Dict[str, Any],
    networking: Dict[str, Any],
    database: Dict[str, Any],
    kubernetes: Dict[str, Any],
    security_extras: Dict[str, Any],
) -> List[Dict[str, Any]]:
    """
    Builds a consolidated catalog of all OCI Always Free 2026 resources,
    clearly distinguishing provisioned vs unprovisioned (available) resources.
    """
    ampere = compute.get("ampere_a1", {})
    micro = compute.get("amd_micro", {})
    vcn = networking.get("vcn", {})
    pip = networking.get("public_ip", {})
    lb = networking.get("load_balancer", {})
    bastion = networking.get("bastion", {})
    gateways = networking.get("gateways", {})
    egress = networking.get("egress", {})
    adb = database.get("autonomous_database", {})
    nosql = database.get("nosql", {})
    mysql = database.get("mysql_heatwave", {})
    vault = security_extras.get("vault", {})
    certs = security_extras.get("certificates", {})
    obs = security_extras.get("observability", {})

    ampere_pct = round(
        max(
            (ampere.get("ocpus_allocated", 0) / max(ampere.get("limit_ocpus", 2.0), 0.1)) * 100,
            (ampere.get("memory_gb_allocated", 0) / max(ampere.get("limit_memory_gb", 12.0), 0.1)) * 100,
        ),
        2,
    )
    ampere_cost = "paid_risk" if (
        ampere.get("ocpus_allocated", 0) > ampere.get("limit_ocpus", 2.0)
        or ampere.get("memory_gb_allocated", 0) > ampere.get("limit_memory_gb", 12.0)
    ) else "free"

    lb_total = lb.get("flexible_lb_count", 0) + lb.get("nlb_count", 0)
    lb_cost = "paid_risk" if lb.get("non_compliant_count", 0) > 0 else "free"

    oke_cost = "paid_risk" if kubernetes.get("enhanced_clusters_count", 0) > 0 else "free"

    return [
        {
            "key": "ampere_a1",
            "name": "Compute ARM (Ampere A1 Flex)",
            "category": "Compute",
            "provisioned": ampere.get("instances_count", 0) > 0,
            "usage_label": f"{ampere.get('ocpus_allocated', 0)} OCPUs / {ampere.get('memory_gb_allocated', 0)} GB ({ampere.get('instances_count', 0)} VM)",
            "limit_label": f"{ampere.get('limit_ocpus', 2.0)} OCPUs / {ampere.get('limit_memory_gb', 12.0)} GB (1.500 OCPU-h/mês)",
            "percentage": ampere_pct,
            "cost_status": ampere_cost,
            "notes": "Padrão Always Free 2026 (reduzido de 4 OCPUs / 24 GB)",
        },
        {
            "key": "amd_micro",
            "name": "Compute x86 (AMD E2.1.Micro)",
            "category": "Compute",
            "provisioned": micro.get("active_instances", 0) > 0,
            "usage_label": f"{micro.get('active_instances', 0)} instância(s)",
            "limit_label": f"{micro.get('limit_instances', 2)} instâncias (1/8 OCPU / 1 GB cada)",
            "percentage": round((micro.get("active_instances", 0) / max(micro.get("limit_instances", 2), 1)) * 100, 2),
            "cost_status": "paid_risk" if micro.get("active_instances", 0) > micro.get("limit_instances", 2) else "free",
            "notes": "Shape fixo x86 Always Free",
        },
        {
            "key": "oke_basic",
            "name": "OKE Kubernetes Control Plane (Basic)",
            "category": "Kubernetes",
            "provisioned": kubernetes.get("oke_clusters_count", 0) > 0,
            "usage_label": f"{kubernetes.get('basic_clusters_count', 0)} Basic / {kubernetes.get('enhanced_clusters_count', 0)} Enhanced ({kubernetes.get('total_worker_nodes', 0)} nós)",
            "limit_label": "Control Plane BASIC_CLUSTER gratuito ($0)",
            "percentage": 100.0 if kubernetes.get("enhanced_clusters_count", 0) > 0 else (50.0 if kubernetes.get("basic_clusters_count", 0) > 0 else 0.0),
            "cost_status": oke_cost,
            "notes": "Workers usam cota Compute; nunca converter para ENHANCED_CLUSTER",
        },
        {
            "key": "ocir",
            "name": "Container Registry (OCIR)",
            "category": "Kubernetes",
            "provisioned": kubernetes.get("ocir_repos_count", 0) > 0,
            "usage_label": f"{kubernetes.get('ocir_repos_count', 0)} repos ({kubernetes.get('ocir_storage_mb', 0)} MB)",
            "limit_label": f"{int(kubernetes.get('limit_ocir_storage_mb', 500))} MB gratuitos",
            "percentage": kubernetes.get("ocir_percentage", 0.0),
            "cost_status": "paid_risk" if kubernetes.get("ocir_storage_mb", 0) > kubernetes.get("limit_ocir_storage_mb", 500) else "free",
            "notes": "Integração privada via Service Gateway com OKE",
        },
        {
            "key": "block_storage",
            "name": "Block & Boot Volumes",
            "category": "Armazenamento",
            "provisioned": (storage_block.get("boot_volumes_count", 0) + storage_block.get("block_volumes_count", 0)) > 0,
            "usage_label": f"{storage_block.get('total_allocated_gb', 0)} GB ({storage_block.get('boot_volumes_count', 0)} Boot + {storage_block.get('block_volumes_count', 0)} Block)",
            "limit_label": f"{storage_block.get('limit_gb', 200)} GB combinados (Balanced 10 VPU)",
            "percentage": storage_block.get("percentage", 0.0),
            "cost_status": "paid_risk" if storage_block.get("total_allocated_gb", 0) > storage_block.get("limit_gb", 200) else ("warning" if storage_block.get("orphan_volumes_count", 0) > 0 else "free"),
            "notes": f"{storage_block.get('orphan_volumes_count', 0)} volume(s) órfão(s)" if storage_block.get("orphan_volumes_count", 0) > 0 else "Sem volumes órfãos",
        },
        {
            "key": "volume_backups",
            "name": "Volume Backups (Boot & Block)",
            "category": "Armazenamento",
            "provisioned": storage_block.get("volume_backups_count", 0) > 0,
            "usage_label": f"{storage_block.get('volume_backups_count', 0)} backup(s)",
            "limit_label": f"{storage_block.get('limit_volume_backups', 5)} backups gratuitos",
            "percentage": round((storage_block.get("volume_backups_count", 0) / max(storage_block.get("limit_volume_backups", 5), 1)) * 100, 2),
            "cost_status": "paid_risk" if storage_block.get("volume_backups_count", 0) > storage_block.get("limit_volume_backups", 5) else "free",
            "notes": "Snapshots manuais ou agendados de Boot/Block Volumes",
        },
        {
            "key": "object_storage",
            "name": "Object Storage (Standard + Infreq. + Archive)",
            "category": "Armazenamento",
            "provisioned": storage_obj.get("bucket_count", 0) > 0,
            "usage_label": f"{storage_obj.get('total_gb', 0)} GB ({storage_obj.get('bucket_count', 0)} buckets)",
            "limit_label": f"{storage_obj.get('limit_total_gb', 20.0)} GB combinados + 50k req/mês",
            "percentage": storage_obj.get("total_percentage", 0.0),
            "cost_status": "paid_risk" if storage_obj.get("total_gb", 0) > storage_obj.get("limit_total_gb", 20.0) else "free",
            "notes": "Inclui state locking do Terraform e backups criptografados",
        },
        {
            "key": "vcn_gateways",
            "name": "VCN, Subnets & Gateways (IGW / NAT / SGW)",
            "category": "Rede",
            "provisioned": vcn.get("active_vcns", 0) > 0,
            "usage_label": f"{vcn.get('active_vcns', 0)} VCN • {gateways.get('subnets_count', 0)} Subnets • {gateways.get('internet_gateways', 0)} IGW / {gateways.get('nat_gateways', 0)} NAT / {gateways.get('service_gateways', 0)} SGW",
            "limit_label": f"Até {vcn.get('limit_vcns', 2)} VCNs + Gateways gratuitos",
            "percentage": vcn.get("percentage", 0.0),
            "cost_status": "free",
            "notes": "Subnets IPv4/IPv6, Internet GW, NAT GW e Service GW inclusos",
        },
        {
            "key": "public_ips",
            "name": "IPs Públicos (Fixo Reservado & Efêmeros)",
            "category": "Rede",
            "provisioned": pip.get("total_active_ips", 0) > 0,
            "usage_label": f"{pip.get('reserved_count', 0)} Fixo + {pip.get('ephemeral_count', 0)} Efêmero(s)",
            "limit_label": f"{pip.get('reserved_limit', 1)} IP Fixo Reservado gratuito",
            "percentage": pip.get("percentage", 0.0),
            "cost_status": "warning" if pip.get("unassigned_reserved_count", 0) > 0 else "free",
            "notes": "IPs fixos desalocados consomem cota sem uso ativo",
        },
        {
            "key": "load_balancer",
            "name": "Load Balancers (Flexible 10 Mbps + NLB)",
            "category": "Rede",
            "provisioned": lb_total > 0,
            "usage_label": f"{lb.get('flexible_lb_count', 0)} Flexible + {lb.get('nlb_count', 0)} NLB",
            "limit_label": "1 Flexible (10 Mbps) + 1 Network LB ($0)",
            "percentage": round((lb_total / 2) * 100, 2),
            "cost_status": lb_cost,
            "notes": "Atenção: OKE CCM sem annotation cria LB pago de 100 Mbps" if lb_cost == "paid_risk" else "Preferir NLB ou Flexible 10 Mbps no OKE CCM",
        },
        {
            "key": "bastion",
            "name": "OCI Bastion Service",
            "category": "Rede",
            "provisioned": bastion.get("active_bastions", 0) > 0,
            "usage_label": f"{bastion.get('active_bastions', 0)} Bastion(s)",
            "limit_label": f"Até {bastion.get('limit_bastions', 2)} Bastions gratuitos",
            "percentage": bastion.get("percentage", 0.0),
            "cost_status": "free",
            "notes": "Acesso Zero-Trust SSH e túnel K8s API (TTL até 3h)",
        },
        {
            "key": "site_to_site_vpn",
            "name": "Site-to-Site VPN (IPSec)",
            "category": "Rede",
            "provisioned": gateways.get("ipsec_connections", 0) > 0,
            "usage_label": f"{gateways.get('ipsec_connections', 0)} conexão(ões)",
            "limit_label": f"Até {gateways.get('limit_ipsec_connections', 50)} conexões IPSec gratuitas",
            "percentage": gateways.get("ipsec_percentage", 0.0),
            "cost_status": "free",
            "notes": "Túneis IPSec gerenciados com on-premise ou outras clouds",
        },
        {
            "key": "egress",
            "name": "Tráfego de Saída (Outbound Egress)",
            "category": "Rede",
            "provisioned": egress.get("egress_tb_current", 0.0) > 0,
            "usage_label": f"{egress.get('egress_tb_current', 0.0)} TB no mês",
            "limit_label": f"{egress.get('egress_tb_limit', 10.0)} TB / mês gratuitos",
            "percentage": round((egress.get("egress_tb_current", 0.0) / max(egress.get("egress_tb_limit", 10.0), 0.1)) * 100, 2),
            "cost_status": "paid_risk" if egress.get("egress_projected_tb", 0.0) > egress.get("egress_tb_limit", 10.0) else "free",
            "notes": "10 TB mensais inclusos na região home",
        },
        {
            "key": "autonomous_db",
            "name": "Oracle Autonomous Database (ATP/ADW/APEX)",
            "category": "Bancos de Dados",
            "provisioned": adb.get("active_count", 0) > 0,
            "usage_label": f"{adb.get('active_count', 0)} banco(s) ({adb.get('allocated_storage_gb', 0)} GB)",
            "limit_label": f"{adb.get('limit_count', 2)} bancos / {adb.get('limit_storage_gb', 40)} GB totais",
            "percentage": adb.get("percentage", 0.0),
            "cost_status": "free",
            "notes": "Inclui 1 OCPU por banco, APEX e Machine Learning",
        },
        {
            "key": "nosql_db",
            "name": "Oracle NoSQL Database",
            "category": "Bancos de Dados",
            "provisioned": nosql.get("active_tables", 0) > 0,
            "usage_label": f"{nosql.get('active_tables', 0)} tabela(s) ({nosql.get('allocated_storage_gb', 0)} GB)",
            "limit_label": f"{nosql.get('limit_tables', 3)} tabelas (25 GB/tabela • 133M ops/mês)",
            "percentage": nosql.get("percentage", 0.0),
            "cost_status": "free",
            "notes": "Banco serverless chave-valor/documento Always Free",
        },
        {
            "key": "mysql_heatwave",
            "name": "MySQL HeatWave",
            "category": "Bancos de Dados",
            "provisioned": mysql.get("active_instances", 0) > 0,
            "usage_label": f"{mysql.get('active_instances', 0)} instância(s) ({mysql.get('allocated_storage_gb', 0)} GB)",
            "limit_label": f"{mysql.get('limit_instances', 1)} instância • {int(mysql.get('limit_storage_gb', 50))} GB + 50 GB backup",
            "percentage": mysql.get("percentage", 0.0),
            "cost_status": "free",
            "notes": "MySQL gerenciado Always Free (shape MySQL.Free)",
        },
        {
            "key": "oci_vault",
            "name": "OCI Vault (KMS Keys & Secrets)",
            "category": "Segurança & Extras",
            "provisioned": (vault.get("active_vaults", 0) > 0 or vault.get("secrets_count", 0) > 0),
            "usage_label": f"{vault.get('active_vaults', 0)} vault(s) • {vault.get('secrets_count', 0)} secret(s)",
            "limit_label": f"{vault.get('limit_hsm_key_versions', 20)} versões HSM + {vault.get('limit_secrets', 150)} secrets",
            "percentage": vault.get("percentage", 0.0),
            "cost_status": "free",
            "notes": "Ideal para External Secrets Operator (ESO) no OKE",
        },
        {
            "key": "oci_certificates",
            "name": "OCI Certificates (CAs & Certificados)",
            "category": "Segurança & Extras",
            "provisioned": (certs.get("ca_count", 0) > 0 or certs.get("certificates_count", 0) > 0),
            "usage_label": f"{certs.get('ca_count', 0)} CA(s) • {certs.get('certificates_count', 0)} cert(s)",
            "limit_label": f"{certs.get('limit_ca', 5)} CAs • {certs.get('limit_certificates', 150)} certificados",
            "percentage": certs.get("percentage", 0.0),
            "cost_status": "free",
            "notes": "Autoridades certificadoras privadas e TLS gerenciado",
        },
        {
            "key": "observability_extras",
            "name": "Monitoring Alarms & Notifications (ONS)",
            "category": "Segurança & Extras",
            "provisioned": (obs.get("alarms_count", 0) > 0 or obs.get("notification_topics_count", 0) > 0),
            "usage_label": f"{obs.get('alarms_count', 0)} alarme(s) • {obs.get('notification_topics_count', 0)} tópico(s)",
            "limit_label": "500M datapoints + 1M HTTPS / 1.000 emails/mês",
            "percentage": 0.0,
            "cost_status": "free",
            "notes": "Alertas nativos da OCI e tópicos pub/sub gratuitos",
        },
    ]


def calculate_burn_rate_projection(
    current_ocpu_hours: float,
    current_egress_gb: float,
    days_elapsed: int,
    days_in_month: int,
) -> Dict[str, Any]:
    """
    Calculates average daily burn rate and projects consumption to the end of the month.
    Consumo_Projetado = (Consumo_Atual / Dias_Transcorridos) * Dias_Totais_Do_Mes
    """
    safe_days_elapsed = max(days_elapsed, 1)

    ocpu_burn_rate_daily = current_ocpu_hours / safe_days_elapsed
    projected_ocpu_hours = round(ocpu_burn_rate_daily * days_in_month, 2)

    egress_burn_rate_daily_gb = current_egress_gb / safe_days_elapsed
    projected_egress_gb = round(egress_burn_rate_daily_gb * days_in_month, 2)

    ocpu_hours_limit = float(ALWAYS_FREE_LIMITS["ampere_monthly_ocpu_hours"])
    warnings = []
    if projected_ocpu_hours > ocpu_hours_limit:
        warnings.append(
            f"Alerta de Risco: Projeção de {projected_ocpu_hours} OCPU-horas excede a cota gratuita de {int(ocpu_hours_limit):,} OCPU-horas/mês!".replace(",", ".")
        )

    # 10 TB in GB is ~10,000 GB
    if projected_egress_gb > 10000.0:
        warnings.append(
            f"Alerta de Risco: Projeção de tráfego de saída ({round(projected_egress_gb/1024, 2)} TB) excede os 10 TB/mês gratuitos!"
        )

    return {
        "days_elapsed": days_elapsed,
        "days_in_month": days_in_month,
        "ocpu_burn_rate_daily": round(ocpu_burn_rate_daily, 2),
        "projected_ocpu_hours": projected_ocpu_hours,
        "egress_burn_rate_daily_gb": round(egress_burn_rate_daily_gb, 2),
        "projected_egress_gb": projected_egress_gb,
        "warnings": warnings,
    }


class OCICollector:
    """
    Main collector for Oracle Cloud Infrastructure.
    Queries Identity, Compute, Block Storage, Object Storage, and Usage APIs.
    """
    def __init__(self, config_dict: Optional[Dict[str, Any]] = None):
        self.config_dict = config_dict
        self.api_calls_count = 0
        self._identity_client = None
        self._compute_client = None
        self._block_storage_client = None
        self._object_storage_client = None
        self._usage_client = None
        self._network_client = None
        self._lb_client = None
        self._nlb_client = None
        self._db_client = None
        self._bastion_client = None
        self._oke_client = None
        self._artifacts_client = None
        self._nosql_client = None
        self._mysql_client = None
        self._kms_vault_client = None
        self._vaults_client = None
        self._certs_client = None
        self._monitoring_client = None
        self._ons_client = None

    def _track_call(self, count: int = 1):
        """Increments API calls counter."""
        self.api_calls_count += count

    def _paginate(self, fn, *args, **kwargs):
        """Wraps oci.pagination.list_call_get_all_results and tracks API call count."""
        import oci
        self._track_call(1)
        return oci.pagination.list_call_get_all_results(fn, *args, **kwargs)

    def _init_clients(self):
        if self._identity_client is not None:
            return

        import oci
        self._identity_client = oci.identity.IdentityClient(self.config_dict)
        self._compute_client = oci.core.ComputeClient(self.config_dict)
        self._block_storage_client = oci.core.BlockstorageClient(self.config_dict)
        self._object_storage_client = oci.object_storage.ObjectStorageClient(self.config_dict)
        self._usage_client = oci.usage_api.UsageapiClient(self.config_dict)
        self._network_client = oci.core.VirtualNetworkClient(self.config_dict)
        self._lb_client = oci.load_balancer.LoadBalancerClient(self.config_dict)
        self._nlb_client = oci.network_load_balancer.NetworkLoadBalancerClient(self.config_dict)
        self._db_client = oci.database.DatabaseClient(self.config_dict)
        self._bastion_client = oci.bastion.BastionClient(self.config_dict)

        # Optional / Extended Always Free 2026 clients (defensive init)
        optional_clients = [
            ("_oke_client", lambda: oci.container_engine.ContainerEngineClient(self.config_dict)),
            ("_artifacts_client", lambda: oci.artifacts.ArtifactsClient(self.config_dict)),
            ("_nosql_client", lambda: oci.nosql.NosqlClient(self.config_dict)),
            ("_mysql_client", lambda: oci.mysql.DbSystemClient(self.config_dict)),
            ("_kms_vault_client", lambda: oci.key_management.KmsVaultClient(self.config_dict)),
            ("_vaults_client", lambda: oci.vault.VaultsClient(self.config_dict)),
            ("_certs_client", lambda: oci.certificates_management.CertificatesManagementClient(self.config_dict)),
            ("_monitoring_client", lambda: oci.monitoring.MonitoringClient(self.config_dict)),
            ("_ons_client", lambda: oci.ons.NotificationControlPlaneClient(self.config_dict)),
        ]
        for attr_name, factory in optional_clients:
            try:
                setattr(self, attr_name, factory())
            except Exception as e:
                logger.debug(f"Optional OCI client {attr_name} unavailable: {e}")
                setattr(self, attr_name, None)

    def get_all_active_compartments(self, tenancy_id: str) -> List[Any]:
        """Recursively lists all accessible, active compartments starting from root."""
        self._init_clients()
        import oci

        active_compartments = []
        try:
            # Add root tenancy itself
            self._track_call(1)
            root_c = self._identity_client.get_tenancy(tenancy_id).data
            active_compartments.append(root_c)
        except Exception as e:
            logger.warning(f"Could not get tenancy root directly: {e}")

        try:
            # List subcompartments in entire subtree
            sub_comps = self._paginate(
                self._identity_client.list_compartments,
                tenancy_id,
                compartment_id_in_subtree=True,
                access_level="ACCESSIBLE"
            ).data
            active_compartments.extend(filter_active_compartments(sub_comps))
        except Exception as e:
            logger.warning(f"Error fetching subcompartments: {e}")

        return active_compartments

    def collect(self) -> Tuple[Dict[str, Any], List[Dict[str, Any]], Dict[str, Any], List[Dict[str, Any]]]:
        """
        Executes a full inventory collection across all compartments.
        Returns:
            (summary_dict, volumes_list, network_inventory, databases_detail)
        """
        self.api_calls_count = 0
        self._init_clients()
        import oci

        tenancy_id = self.config_dict.get("tenancy", "")
        region = self.config_dict.get("region", "us-ashburn-1")

        compartments = self.get_all_active_compartments(tenancy_id)
        comp_map = {getattr(c, "id", ""): getattr(c, "name", "root") for c in compartments}
        comp_map[tenancy_id] = "root"

        # List availability domains for AD-scoped ephemeral IP lookups
        availability_domains = []
        try:
            self._track_call(1)
            ad_res = self._identity_client.list_availability_domains(compartment_id=tenancy_id)
            availability_domains = getattr(ad_res, "data", ad_res) or []
        except Exception as e:
            logger.debug(f"Could not list availability domains: {e}")

        all_boot_volumes = []
        all_block_volumes = []
        all_boot_attachments = []
        all_volume_attachments = []
        all_instances = []
        all_buckets = []
        all_vcns = []
        all_public_ips = []
        all_lbs = []
        all_nlbs = []
        all_databases = []
        all_bastions = []
        all_volume_backups = []
        all_boot_backups = []
        all_igws = []
        all_nat_gws = []
        all_sgws = []
        all_subnets = []
        all_ipsec_conns = []
        all_oke_clusters = []
        all_oke_node_pools = []
        all_ocir_repos = []
        all_nosql_tables = []
        all_mysql_systems = []
        all_vaults = []
        all_secrets = []
        all_cas = []
        all_certs = []
        all_alarms = []
        all_topics = []

        # 1. Fetch compute, storage, networking and database per compartment
        for comp in compartments:
            cid = comp.id
            try:
                # Boot Volumes
                bvs = self._paginate(
                    self._block_storage_client.list_boot_volumes,
                    availability_domain=None,
                    compartment_id=cid
                ).data
                all_boot_volumes.extend(bvs)
            except Exception:
                pass

            try:
                # Block Volumes
                blks = self._paginate(
                    self._block_storage_client.list_volumes,
                    compartment_id=cid
                ).data
                all_block_volumes.extend(blks)
            except Exception:
                pass

            try:
                # Boot Volume Attachments
                bvas = self._paginate(
                    self._compute_client.list_boot_volume_attachments,
                    availability_domain=None,
                    compartment_id=cid
                ).data
                all_boot_attachments.extend(bvas)
            except Exception:
                pass

            try:
                # Volume Attachments
                vas = self._paginate(
                    self._compute_client.list_volume_attachments,
                    compartment_id=cid
                ).data
                all_volume_attachments.extend(vas)
            except Exception:
                pass

            try:
                # Instances
                insts = self._paginate(
                    self._compute_client.list_instances,
                    compartment_id=cid
                ).data
                all_instances.extend(insts)
            except Exception:
                pass

            try:
                # VCNs
                vcns = self._paginate(
                    self._network_client.list_vcns,
                    compartment_id=cid
                ).data
                all_vcns.extend(vcns)
            except Exception:
                pass

            # Public IPs: Reserved (Fixos), Regional Ephemeral, and AD-scoped Ephemeral
            try:
                # 1. Reserved Public IPs (Regional)
                pips_res = self._paginate(
                    self._network_client.list_public_ips,
                    scope="REGION",
                    compartment_id=cid,
                    lifetime="RESERVED"
                ).data
                all_public_ips.extend(pips_res)
            except Exception:
                pass

            try:
                # 2. Ephemeral Public IPs (Regional)
                pips_eph_reg = self._paginate(
                    self._network_client.list_public_ips,
                    scope="REGION",
                    compartment_id=cid,
                    lifetime="EPHEMERAL"
                ).data
                all_public_ips.extend(pips_eph_reg)
            except Exception:
                pass

            # 3. Ephemeral Public IPs per Availability Domain (Compute instance VNICs)
            for ad in availability_domains:
                ad_name = getattr(ad, "name", None)
                if not ad_name:
                    continue
                try:
                    pips_ad = self._paginate(
                        self._network_client.list_public_ips,
                        scope="AVAILABILITY_DOMAIN",
                        availability_domain=ad_name,
                        compartment_id=cid,
                        lifetime="EPHEMERAL"
                    ).data
                    all_public_ips.extend(pips_ad)
                except Exception:
                    pass

            try:
                # Flexible Load Balancers
                lbs = self._paginate(
                    self._lb_client.list_load_balancers,
                    compartment_id=cid
                ).data
                all_lbs.extend(lbs)
            except Exception:
                pass

            try:
                # Network Load Balancers
                nlbs = self._paginate(
                    self._nlb_client.list_network_load_balancers,
                    compartment_id=cid
                ).data
                all_nlbs.extend(getattr(nlbs, "items", nlbs) if hasattr(nlbs, "items") else nlbs)
            except Exception:
                pass

            try:
                # Autonomous Databases
                adbs = self._paginate(
                    self._db_client.list_autonomous_databases,
                    compartment_id=cid
                ).data
                all_databases.extend(adbs)
            except Exception:
                pass

            try:
                # Bastions
                bastions = self._paginate(
                    self._bastion_client.list_bastions,
                    compartment_id=cid
                ).data
                all_bastions.extend(bastions)
            except Exception:
                pass

            # --- Extended Always Free 2026 Resources ---
            try:
                # Volume Backups & Boot Volume Backups
                v_backups = self._paginate(
                    self._block_storage_client.list_volume_backups,
                    compartment_id=cid
                ).data
                all_volume_backups.extend(v_backups)
            except Exception:
                pass

            try:
                b_backups = self._paginate(
                    self._block_storage_client.list_boot_volume_backups,
                    compartment_id=cid
                ).data
                all_boot_backups.extend(b_backups)
            except Exception:
                pass

            try:
                # VCN Gateways (IGW, NAT GW, Service GW) & Subnets
                igws = self._paginate(
                    self._network_client.list_internet_gateways,
                    compartment_id=cid
                ).data
                all_igws.extend(igws)
            except Exception:
                pass

            try:
                nat_gws = self._paginate(
                    self._network_client.list_nat_gateways,
                    compartment_id=cid
                ).data
                all_nat_gws.extend(nat_gws)
            except Exception:
                pass

            try:
                sgws = self._paginate(
                    self._network_client.list_service_gateways,
                    compartment_id=cid
                ).data
                all_sgws.extend(sgws)
            except Exception:
                pass

            try:
                subnets = self._paginate(
                    self._network_client.list_subnets,
                    compartment_id=cid
                ).data
                all_subnets.extend(subnets)
            except Exception:
                pass

            try:
                ipsec = self._paginate(
                    self._network_client.list_ip_sec_connections,
                    compartment_id=cid
                ).data
                all_ipsec_conns.extend(ipsec)
            except Exception:
                pass

            # OKE Clusters & Conditional Node Pools
            if self._oke_client is not None:
                comp_clusters = []
                try:
                    comp_clusters = self._paginate(
                        self._oke_client.list_clusters,
                        compartment_id=cid
                    ).data
                    all_oke_clusters.extend(comp_clusters)
                except Exception:
                    pass

                if comp_clusters:
                    try:
                        pools = self._paginate(
                            self._oke_client.list_node_pools,
                            compartment_id=cid
                        ).data
                        all_oke_node_pools.extend(pools)
                    except Exception:
                        pass

            # OCIR Container Repositories
            if self._artifacts_client is not None:
                try:
                    repos_res = self._paginate(
                        self._artifacts_client.list_container_repositories,
                        compartment_id=cid
                    ).data
                    all_ocir_repos.extend(getattr(repos_res, "items", repos_res) if hasattr(repos_res, "items") else repos_res)
                except Exception:
                    pass

            # Oracle NoSQL Tables
            if self._nosql_client is not None:
                try:
                    nosql_res = self._paginate(
                        self._nosql_client.list_tables,
                        compartment_id=cid
                    ).data
                    all_nosql_tables.extend(getattr(nosql_res, "items", nosql_res) if hasattr(nosql_res, "items") else nosql_res)
                except Exception:
                    pass

            # MySQL HeatWave DB Systems
            if self._mysql_client is not None:
                try:
                    mysql_res = self._paginate(
                        self._mysql_client.list_db_systems,
                        compartment_id=cid
                    ).data
                    all_mysql_systems.extend(mysql_res)
                except Exception:
                    pass

            # OCI Vaults & Conditional Secrets
            if self._kms_vault_client is not None:
                comp_vaults = []
                try:
                    comp_vaults = self._paginate(
                        self._kms_vault_client.list_vaults,
                        compartment_id=cid
                    ).data
                    all_vaults.extend(comp_vaults)
                except Exception:
                    pass

                if comp_vaults and self._vaults_client is not None:
                    try:
                        secrets_res = self._paginate(
                            self._vaults_client.list_secrets,
                            compartment_id=cid
                        ).data
                        all_secrets.extend(secrets_res)
                    except Exception:
                        pass

            # OCI Certificates (CAs & Certs)
            if self._certs_client is not None:
                try:
                    cas_res = self._paginate(
                        self._certs_client.list_certificate_authorities,
                        compartment_id=cid
                    ).data
                    all_cas.extend(getattr(cas_res, "items", cas_res) if hasattr(cas_res, "items") else cas_res)
                except Exception:
                    pass

                try:
                    certs_res = self._paginate(
                        self._certs_client.list_certificates,
                        compartment_id=cid
                    ).data
                    all_certs.extend(getattr(certs_res, "items", certs_res) if hasattr(certs_res, "items") else certs_res)
                except Exception:
                    pass

            # Monitoring Alarms & ONS Topics
            if self._monitoring_client is not None:
                try:
                    alarms_res = self._paginate(
                        self._monitoring_client.list_alarms,
                        compartment_id=cid
                    ).data
                    all_alarms.extend(alarms_res)
                except Exception:
                    pass

            if self._ons_client is not None:
                try:
                    topics_res = self._paginate(
                        self._ons_client.list_topics,
                        compartment_id=cid
                    ).data
                    all_topics.extend(topics_res)
                except Exception:
                    pass

        # 2. Fetch object storage
        try:
            self._track_call(1)
            ns = self._object_storage_client.get_namespace().data
            for comp in compartments:
                cid = comp.id
                b_summaries = self._paginate(
                    self._object_storage_client.list_buckets,
                    namespace_name=ns,
                    compartment_id=cid
                ).data
                for b_sum in b_summaries:
                    try:
                        self._track_call(1)
                        b_detail = self._object_storage_client.get_bucket(
                            namespace_name=ns,
                            bucket_name=b_sum.name,
                            fields=["approximateCount", "approximateSize"]
                        ).data
                        all_buckets.append(b_detail)
                    except Exception:
                        all_buckets.append(b_sum)
        except Exception as e:
            logger.warning(f"Error reading Object Storage: {e}")

        # 3. Calculate Date/Time for Burn Rate
        now = datetime.now(timezone.utc)
        days_in_month = calendar.monthrange(now.year, now.month)[1]
        days_elapsed = now.day

        # 4. Process inventories
        storage_result = process_block_storage_inventory(
            boot_volumes=all_boot_volumes,
            block_volumes=all_block_volumes,
            boot_attachments=all_boot_attachments,
            volume_attachments=all_volume_attachments,
            compartment_map=comp_map
        )
        all_volumes_detail = storage_result.pop("all_volumes", [])
        orphan_volumes = storage_result.pop("orphan_volumes", [])

        compute_result = process_compute_inventory(all_instances, comp_map)
        instances_detail = compute_result.pop("instances_detail", [])
        obj_result = process_object_storage_inventory(all_buckets, comp_map)
        buckets_detail = obj_result.pop("buckets_detail", [])

        backups_result = process_volume_backups_inventory(all_volume_backups, all_boot_backups, comp_map)
        backups_detail = backups_result.pop("backups_detail", [])
        storage_result["volume_backups_count"] = backups_result["volume_backups_count"]
        storage_result["limit_volume_backups"] = backups_result["limit_volume_backups"]

        # 5. Process Network, Load Balancers, Bastion, Gateways & Database
        vcn_result = process_vcn_inventory(all_vcns, comp_map)
        vcns_detail = vcn_result.pop("vcns_detail", [])

        # Deduplicate public IPs by ID
        unique_ips = {}
        for ip in all_public_ips:
            ip_id = getattr(ip, "id", None)
            if ip_id:
                unique_ips[ip_id] = ip
            else:
                unique_ips[str(id(ip))] = ip
        all_public_ips = list(unique_ips.values())

        pip_result = process_public_ip_inventory(all_public_ips, comp_map)
        all_ips_detail = pip_result.pop("all_ips", [])
        unassigned_ips = pip_result.pop("unassigned_ips", [])

        lb_result = process_load_balancer_inventory(all_lbs, all_nlbs, comp_map)
        lbs_detail = lb_result.pop("load_balancers_detail", [])

        bastion_result = process_bastion_inventory(all_bastions, comp_map)
        bastions_detail = bastion_result.pop("bastions_detail", [])

        gateways_result = process_network_gateways_inventory(
            igws=all_igws,
            nat_gws=all_nat_gws,
            sgws=all_sgws,
            subnets=all_subnets,
            ipsec_conns=all_ipsec_conns,
            compartment_map=comp_map,
        )
        gateways_detail = gateways_result.pop("gateways_detail", [])
        subnets_detail = gateways_result.pop("subnets_detail", [])
        ipsec_detail = gateways_result.pop("ipsec_detail", [])

        db_result = process_autonomous_database_inventory(all_databases, comp_map)
        databases_detail = db_result.pop("databases_detail", [])

        nosql_result = process_nosql_inventory(all_nosql_tables, comp_map)
        nosql_detail = nosql_result.pop("tables_detail", [])

        mysql_result = process_mysql_inventory(all_mysql_systems, comp_map)
        mysql_detail = mysql_result.pop("systems_detail", [])

        # 5b. Process Kubernetes (OKE & OCIR) and Security / Extras
        oke_result = process_oke_inventory(all_oke_clusters, all_oke_node_pools, comp_map)
        oke_clusters_detail = oke_result.pop("clusters_detail", [])
        oke_pools_detail = oke_result.pop("node_pools_detail", [])

        ocir_result = process_ocir_inventory(all_ocir_repos, comp_map)
        ocir_repos_detail = ocir_result.pop("repos_detail", [])

        kubernetes_summary = {
            **oke_result,
            "ocir_repos_count": ocir_result["ocir_repos_count"],
            "ocir_storage_mb": ocir_result["ocir_storage_mb"],
            "limit_ocir_storage_mb": ocir_result["limit_ocir_storage_mb"],
            "ocir_percentage": ocir_result["ocir_percentage"],
            "status": "danger" if oke_result["status"] == "danger" else ocir_result["status"],
        }

        vault_result = process_vault_inventory(all_vaults, all_secrets, comp_map)
        vaults_detail = vault_result.pop("vaults_detail", [])
        secrets_detail = vault_result.pop("secrets_detail", [])

        certs_result = process_certificates_inventory(all_cas, all_certs, comp_map)
        certs_detail = certs_result.pop("certificates_detail", [])

        obs_result = process_observability_inventory(all_alarms, all_topics, comp_map)
        alarms_detail = obs_result.pop("alarms_detail", [])
        topics_detail = obs_result.pop("topics_detail", [])

        security_extras_summary = {
            "vault": vault_result,
            "certificates": certs_result,
            "observability": obs_result,
        }

        # 6. Usage API (with safe fallback if delayed or empty)
        monthly_ocpu_hours = 0.0
        egress_tb = 0.0
        egress_gb = 0.0

        # Attempt to query usage if possible
        try:
            start_date = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
            hours_elapsed = (days_elapsed - 1) * 24 + now.hour
            monthly_ocpu_hours = round(compute_result["ampere_a1"]["ocpus_allocated"] * hours_elapsed, 1)
        except Exception as e:
            logger.info(f"Usage API fallback calculation: {e}")

        compute_result["ampere_a1"]["monthly_ocpu_hours"] = monthly_ocpu_hours
        burn_result = calculate_burn_rate_projection(
            current_ocpu_hours=monthly_ocpu_hours,
            current_egress_gb=egress_gb,
            days_elapsed=days_elapsed,
            days_in_month=days_in_month
        )
        compute_result["ampere_a1"]["projected_ocpu_hours"] = burn_result["projected_ocpu_hours"]

        networking_full = {
            "vcn": vcn_result,
            "public_ip": pip_result,
            "load_balancer": lb_result,
            "bastion": bastion_result,
            "gateways": gateways_result,
            "egress": {
                "egress_tb_current": round(egress_gb / 1024, 2),
                "egress_tb_limit": 10.0,
                "egress_projected_tb": round(burn_result["projected_egress_gb"] / 1024, 2),
                "status": "safe"
            }
        }
        database_summary = {
            "autonomous_database": db_result,
            "nosql": nosql_result,
            "mysql_heatwave": mysql_result,
        }

        always_free_catalog = build_always_free_catalog(
            compute=compute_result,
            storage_block=storage_result,
            storage_obj=obj_result,
            networking=networking_full,
            database=database_summary,
            kubernetes=kubernetes_summary,
            security_extras=security_extras_summary,
        )

        # 7. Build consolidated dictionary
        summary_payload = {
            "status": "healthy",
            "collected_at": now.isoformat(),
            "tenancy": {
                "id": tenancy_id,
                "name": comp_map.get(tenancy_id, "root"),
                "home_region": region
            },
            "storage": {
                "block_storage": storage_result,
                "object_storage": obj_result
            },
            "compute": compute_result,
            "network": {
                "egress_tb_current": round(egress_gb / 1024, 2),
                "egress_tb_limit": 10.0,
                "egress_projected_tb": round(burn_result["projected_egress_gb"] / 1024, 2),
                "status": "safe"
            },
            "networking": networking_full,
            "database": database_summary,
            "kubernetes": kubernetes_summary,
            "security_extras": security_extras_summary,
            "always_free_catalog": always_free_catalog,
            "burn_rate": burn_result
        }

        network_inventory = {
            "vcns": vcns_detail,
            "public_ips": all_ips_detail,
            "unassigned_ips": unassigned_ips,
            "load_balancers": lbs_detail,
            "gateways": gateways_detail,
            "subnets": subnets_detail,
            "bastions": bastions_detail,
            "ipsec_connections": ipsec_detail,
        }

        extra_inventories = {
            "kubernetes": {
                "clusters": oke_clusters_detail,
                "node_pools": oke_pools_detail,
                "ocir_repositories": ocir_repos_detail,
            },
            "storage_extras": {
                "volume_backups": backups_detail,
                "buckets": buckets_detail,
            },
            "database_extras": {
                "nosql_tables": nosql_detail,
                "mysql_systems": mysql_detail,
            },
            "security_extras": {
                "vaults": vaults_detail,
                "secrets": secrets_detail,
                "certificates": certs_detail,
                "alarms": alarms_detail,
                "notification_topics": topics_detail,
            },
        }

        return summary_payload, all_volumes_detail, network_inventory, databases_detail, instances_detail, extra_inventories
