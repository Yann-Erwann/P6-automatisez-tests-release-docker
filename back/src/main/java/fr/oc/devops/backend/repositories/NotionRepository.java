package fr.oc.devops.backend.repositories;

import fr.oc.devops.backend.models.NotionModel;
import org.springframework.data.repository.CrudRepository;

import java.util.Collection;
import java.util.List;

public interface NotionRepository extends CrudRepository<NotionModel, String> {

    List<NotionModel> findByNameIn(Collection<String> names);
}
