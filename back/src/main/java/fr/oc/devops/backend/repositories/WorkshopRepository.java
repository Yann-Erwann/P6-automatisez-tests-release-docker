package fr.oc.devops.backend.repositories;

import fr.oc.devops.backend.models.WorkshopModel;
import org.springframework.data.repository.CrudRepository;

public interface WorkshopRepository extends CrudRepository<WorkshopModel, Integer> {
}
